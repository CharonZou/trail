use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, now, optional_str, require_str, ts, validate_enum, Database,
    OrchestrationError, Task, MAX_DESCRIPTION_CHARS, MAX_TITLE_CHARS,
};

const ALLOWED_SOURCE: [&str; 3] = ["console", "workflow", "automation"];
const ALLOWED_STATUS: [&str; 7] = [
    "proposed",
    "pending_approval",
    "approved",
    "rejected",
    "executing",
    "completed",
    "failed",
];
const ALLOWED_RISK: [&str; 4] = ["low", "medium", "high", "critical"];

/// Terminal task states have no outgoing transitions; a later approval verdict
/// or update must not roll them back.
const TERMINAL_TASK_STATUSES: [&str; 3] = ["rejected", "completed", "failed"];

/// Legal lifecycle transitions for an orchestration task. The approval gate
/// drives `proposed → pending_approval → approved/rejected`; execution then
/// moves `approved → executing → completed/failed`.
fn valid_task_transition(from: &str, to: &str) -> bool {
    if from == to {
        return true;
    }
    if TERMINAL_TASK_STATUSES.contains(&from) {
        return false;
    }
    match from {
        "proposed" => matches!(to, "pending_approval" | "rejected"),
        "pending_approval" => matches!(to, "approved" | "rejected"),
        "approved" => matches!(to, "executing"),
        "executing" => matches!(to, "completed" | "failed"),
        _ => false,
    }
}

fn row_to_task(row: &rusqlite::Row<'_>) -> rusqlite::Result<Task> {
    Ok(Task {
        id: row.get(0)?,
        role_code: row.get(1)?,
        title: row.get(2)?,
        description: row.get(3)?,
        source: row.get(4)?,
        status: row.get(5)?,
        risk_level: row.get(6)?,
        assigned_to: row.get(7)?,
        created_at: ts(row.get(8)?),
        updated_at: ts(row.get(9)?),
    })
}

const SELECT_COLS: &str = "id, role_code, title, description, source, status, risk_level, assigned_to, created_at, updated_at";

pub fn list(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let status = optional_str(params, "status");
    let role_code = optional_str(params, "roleCode");

    let mut sql = format!("SELECT {SELECT_COLS} FROM orchestration_tasks WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if status.is_some() {
        sql.push_str(" AND status = ?");
        binds.push(status.as_deref().unwrap().to_string());
    }
    if role_code.is_some() {
        sql.push_str(" AND role_code = ?");
        binds.push(role_code.as_deref().unwrap().to_string());
    }
    sql.push_str(" ORDER BY updated_at DESC, created_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let tasks = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_task)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "tasks": tasks }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let title = clamp_text(require_str(params, "title")?, MAX_TITLE_CHARS, "title")?;
    let role_code = optional_str(params, "roleCode").unwrap_or_default();
    let description_raw = optional_str(params, "description").unwrap_or_default();
    let description = clamp_text(&description_raw, MAX_DESCRIPTION_CHARS, "description")?;
    let source = validate_enum(
        params
            .get("source")
            .and_then(Value::as_str)
            .unwrap_or("console"),
        &ALLOWED_SOURCE,
        "source",
    )?;
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("proposed"),
        &ALLOWED_STATUS,
        "status",
    )?;
    let risk_level = validate_enum(
        params
            .get("riskLevel")
            .and_then(Value::as_str)
            .unwrap_or("low"),
        &ALLOWED_RISK,
        "riskLevel",
    )?;
    let assigned_to = optional_str(params, "assignedTo").unwrap_or_default();
    let id = Uuid::new_v4().to_string();
    let now = now();

    db.conn().execute(
        "INSERT INTO orchestration_tasks
                (id, role_code, title, description, source, status, risk_level, assigned_to,
                 created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            id,
            role_code,
            title,
            description,
            source,
            status,
            risk_level,
            assigned_to,
            now
        ],
    )?;

    audit_event(
        db,
        "orchestration_task_created",
        json!({ "taskId": id, "title": title, "status": status }),
    );

    let task = get_task(db, &id)?;
    Ok(json!({ "task": task }))
}

pub fn update(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    let existing = get_task(db, &id)?;

    let title = match optional_str(params, "title") {
        Some(value) => Some(clamp_text(&value, MAX_TITLE_CHARS, "title")?),
        None => None,
    };
    let role_code = optional_str(params, "roleCode");
    let description = match optional_str(params, "description") {
        Some(value) => Some(clamp_text(&value, MAX_DESCRIPTION_CHARS, "description")?),
        None => None,
    };
    let source = match params.get("source").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_SOURCE, "source")?),
        None => None,
    };
    let status = match params.get("status").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_STATUS, "status")?),
        None => None,
    };
    let risk_level = match params.get("riskLevel").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_RISK, "riskLevel")?),
        None => None,
    };
    let assigned_to = optional_str(params, "assignedTo");

    if let Some(next_status) = status.as_deref() {
        if next_status != existing.status && !valid_task_transition(&existing.status, next_status) {
            return Err(OrchestrationError::invalid(format!(
                "invalid task transition {} -> {}",
                existing.status, next_status
            )));
        }
    }
    let now = now();

    db.conn().execute(
        "UPDATE orchestration_tasks SET
            title = COALESCE(?2, title),
            role_code = COALESCE(?3, role_code),
            description = COALESCE(?4, description),
            source = COALESCE(?5, source),
            status = COALESCE(?6, status),
            risk_level = COALESCE(?7, risk_level),
            assigned_to = COALESCE(?8, assigned_to),
            updated_at = ?9
         WHERE id = ?1",
        params![
            id,
            title,
            role_code,
            description,
            source,
            status,
            risk_level,
            assigned_to,
            now
        ],
    )?;

    audit_event(
        db,
        "orchestration_task_updated",
        json!({ "taskId": id, "status": status }),
    );

    let task = get_task(db, &id)?;
    Ok(json!({ "task": task }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    let affected = db
        .conn()
        .execute("DELETE FROM orchestration_tasks WHERE id = ?1", params![id])?;
    if affected == 0 {
        return Err(OrchestrationError::not_found("task not found"));
    }
    audit_event(db, "orchestration_task_deleted", json!({ "taskId": id }));
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_task(db: &Database, id: &str) -> Result<Task, OrchestrationError> {
    let task = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM orchestration_tasks WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_task)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("task not found"))?;
    Ok(task)
}
