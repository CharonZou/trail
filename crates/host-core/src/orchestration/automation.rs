use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, now, optional_str, parse_config, require_str, ts, validate_enum,
    Automation, AutomationRun, Database, OrchestrationError, MAX_DESCRIPTION_CHARS, MAX_NAME_CHARS,
};

const ALLOWED_STATUS: [&str; 3] = ["active", "paused", "draft"];
const ALLOWED_RUN_STATUS: [&str; 4] = ["pending", "running", "completed", "failed"];

fn row_to_automation(row: &rusqlite::Row<'_>) -> rusqlite::Result<Automation> {
    Ok(Automation {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        trigger_expr: row.get(3)?,
        action_json: parse_config(row.get::<_, Option<String>>(4)?),
        status: row.get(5)?,
        enabled: row.get::<_, i64>(6)? != 0,
        created_at: ts(row.get(7)?),
        updated_at: ts(row.get(8)?),
    })
}

const AUTOMATION_COLS: &str =
    "id, name, description, trigger_expr, action_json, status, enabled, created_at, updated_at";

pub fn list(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let status = optional_str(params, "status");
    let mut sql = format!("SELECT {AUTOMATION_COLS} FROM orchestration_automations WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if status.is_some() {
        sql.push_str(" AND status = ?");
        binds.push(status.as_deref().unwrap().to_string());
    }
    sql.push_str(" ORDER BY updated_at DESC, created_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let automations = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_automation)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "automations": automations }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let name = clamp_text(require_str(params, "name")?, MAX_NAME_CHARS, "name")?;
    let description_raw = optional_str(params, "description").unwrap_or_default();
    let description = clamp_text(&description_raw, MAX_DESCRIPTION_CHARS, "description")?;
    let trigger_expr = optional_str(params, "triggerExpr").unwrap_or_default();
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("active"),
        &ALLOWED_STATUS,
        "status",
    )?;
    let enabled = params
        .get("enabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let action_json = params
        .get("actionJson")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let action_text = serde_json::to_string(&action_json)
        .map_err(|e| OrchestrationError::internal(e.to_string()))?;

    let id = Uuid::new_v4().to_string();
    let now = now();
    db.conn().execute(
        "INSERT INTO orchestration_automations
                (id, name, description, trigger_expr, action_json, status, enabled,
                 created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
        params![
            id,
            name,
            description,
            trigger_expr,
            action_text,
            status,
            enabled as i64,
            now
        ],
    )?;

    audit_event(
        db,
        "orchestration_automation_created",
        json!({ "automationId": id, "name": name, "triggerExpr": trigger_expr, "status": status }),
    );

    let automation = get_automation(db, &id)?;
    Ok(json!({ "automation": automation }))
}

pub fn update(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    get_automation(db, &id)?;

    let name = match optional_str(params, "name") {
        Some(value) => Some(clamp_text(&value, MAX_NAME_CHARS, "name")?),
        None => None,
    };
    let description = match optional_str(params, "description") {
        Some(value) => Some(clamp_text(&value, MAX_DESCRIPTION_CHARS, "description")?),
        None => None,
    };
    let trigger_expr = optional_str(params, "triggerExpr");
    let status = match params.get("status").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_STATUS, "status")?),
        None => None,
    };
    let enabled = params.get("enabled").and_then(Value::as_bool);
    let action_json = match params.get("actionJson") {
        Some(value) => Some(
            serde_json::to_string(value)
                .map_err(|e| OrchestrationError::internal(e.to_string()))?,
        ),
        None => None,
    };
    let now = now();

    db.conn().execute(
        "UPDATE orchestration_automations SET
            name = COALESCE(?2, name),
            description = COALESCE(?3, description),
            trigger_expr = COALESCE(?4, trigger_expr),
            status = COALESCE(?5, status),
            action_json = COALESCE(?6, action_json),
            enabled = COALESCE(?7, enabled),
            updated_at = ?8
         WHERE id = ?1",
        params![
            id,
            name,
            description,
            trigger_expr,
            status,
            action_json,
            enabled.map(|v| v as i64),
            now
        ],
    )?;

    audit_event(
        db,
        "orchestration_automation_updated",
        json!({ "automationId": id, "status": status }),
    );

    let automation = get_automation(db, &id)?;
    Ok(json!({ "automation": automation }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    let affected = db.conn().execute(
        "DELETE FROM orchestration_automations WHERE id = ?1",
        params![id],
    )?;
    if affected == 0 {
        return Err(OrchestrationError::not_found("automation not found"));
    }
    audit_event(
        db,
        "orchestration_automation_deleted",
        json!({ "automationId": id }),
    );
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_automation(db: &Database, id: &str) -> Result<Automation, OrchestrationError> {
    let automation = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {AUTOMATION_COLS} FROM orchestration_automations WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_automation)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("automation not found"))?;
    Ok(automation)
}

fn row_to_run(row: &rusqlite::Row<'_>) -> rusqlite::Result<AutomationRun> {
    let started_at: Option<i64> = row.get(3)?;
    let finished_at: Option<i64> = row.get(4)?;
    Ok(AutomationRun {
        id: row.get(0)?,
        automation_id: row.get(1)?,
        status: row.get(2)?,
        started_at: started_at.map(ts),
        finished_at: finished_at.map(ts),
        result_json: parse_config(row.get::<_, Option<String>>(5)?),
        error_message: row.get(6)?,
        created_at: ts(row.get(7)?),
    })
}

const RUN_COLS: &str =
    "id, automation_id, status, started_at, finished_at, result_json, error_message, created_at";

pub fn list_runs(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let automation_id = optional_str(params, "automationId");
    let mut sql = format!("SELECT {RUN_COLS} FROM orchestration_automation_runs WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if let Some(automation_id) = &automation_id {
        sql.push_str(" AND automation_id = ?");
        binds.push(automation_id.clone());
    }
    sql.push_str(" ORDER BY created_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let runs = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_run)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "runs": runs }))
}

pub fn create_run(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let automation_id = optional_str(params, "automationId").unwrap_or_default();
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("pending"),
        &ALLOWED_RUN_STATUS,
        "status",
    )?;
    let result_json = params
        .get("resultJson")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let result_text = serde_json::to_string(&result_json)
        .map_err(|e| OrchestrationError::internal(e.to_string()))?;
    let error_raw = optional_str(params, "errorMessage").unwrap_or_default();
    let error_message = clamp_text(&error_raw, MAX_DESCRIPTION_CHARS, "errorMessage")?;

    let id = Uuid::new_v4().to_string();
    let now = now();
    db.conn().execute(
        "INSERT INTO orchestration_automation_runs
                (id, automation_id, status, started_at, finished_at,
                 result_json, error_message, created_at)
             VALUES (?1, ?2, ?3, NULL, NULL, ?4, ?5, ?6)",
        params![id, automation_id, status, result_text, error_message, now],
    )?;

    let run = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {RUN_COLS} FROM orchestration_automation_runs WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_run)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("automation run not found"))?;
    Ok(json!({ "run": run }))
}

const ALLOWED_TRIGGER_SOURCE: [&str; 4] = ["manual", "schedule", "webhook", "event"];

/// Trigger an active, enabled automation: record a run and derive a proposed
/// task that flows through the approval gate before execution.
///
/// The automation `triggerExpr` is not evaluated here (no scheduler expression
/// model yet); this entry accepts an already-resolved trigger and records its
/// source in the run's result payload.
pub fn trigger(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let automation_id = require_str(params, "automationId")?.to_string();
    let automation = get_automation(db, &automation_id)?;
    if automation.status != "active" || !automation.enabled {
        return Err(OrchestrationError::invalid(
            "automation is not active or enabled",
        ));
    }
    let source = validate_enum(
        params
            .get("source")
            .and_then(Value::as_str)
            .unwrap_or("manual"),
        &ALLOWED_TRIGGER_SOURCE,
        "source",
    )?;
    let payload = params.get("payload").cloned().unwrap_or_else(|| json!({}));

    let run = create_run(
        db,
        &json!({
            "automationId": automation_id,
            "status": "running",
            "resultJson": { "source": source, "payload": payload },
        }),
    )?;

    let task = super::tasks::create(
        db,
        &json!({
            "title": automation.name,
            "description": automation.description,
            "source": "automation",
            "riskLevel": "low",
        }),
    )?;

    audit_event(
        db,
        "orchestration_automation_triggered",
        json!({
            "automationId": automation_id,
            "source": source,
            "runId": run["run"]["id"],
            "taskId": task["task"]["id"],
        }),
    );

    Ok(json!({ "run": run["run"], "task": task["task"] }))
}
