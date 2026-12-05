use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, now, optional_str, require_str, ts, Database, Department,
    OrchestrationError, MAX_NAME_CHARS,
};

fn row_to_department(row: &rusqlite::Row<'_>) -> rusqlite::Result<Department> {
    Ok(Department {
        id: row.get(0)?,
        name: row.get(1)?,
        sort_order: row.get(2)?,
        head_code: row.get(3)?,
        avatar: row.get(4)?,
        created_at: ts(row.get(5)?),
        updated_at: ts(row.get(6)?),
    })
}

const SELECT_COLS: &str = "id, name, sort_order, head_code, avatar, created_at, updated_at";

pub fn list(db: &Database) -> Result<Value, OrchestrationError> {
    let mut statement = db.conn().prepare_cached(&format!(
        "SELECT {SELECT_COLS} FROM orchestration_departments ORDER BY sort_order ASC, name ASC"
    ))?;
    let departments = statement
        .query_map([], row_to_department)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "departments": departments }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let name = clamp_text(require_str(params, "name")?, MAX_NAME_CHARS, "name")?;
    let sort_order = params.get("sortOrder").and_then(Value::as_i64).unwrap_or(0);
    let head_code = optional_str(params, "headCode").unwrap_or_default();
    let avatar = optional_str(params, "avatar").unwrap_or_default();
    let id = Uuid::new_v4().to_string();
    let now = now();

    db.conn()
        .execute(
            "INSERT INTO orchestration_departments
                (id, name, sort_order, head_code, avatar, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![id, name, sort_order, head_code, avatar, now],
        )
        .map_err(|error| {
            if error.to_string().contains("UNIQUE constraint failed") {
                OrchestrationError::invalid("department name already exists")
            } else {
                OrchestrationError::from(error)
            }
        })?;

    audit_event(
        db,
        "orchestration_department_created",
        json!({ "departmentId": id, "name": name }),
    );

    let department = get_department(db, &id)?;
    Ok(json!({ "department": department }))
}

pub fn update(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    get_department(db, &id)?;

    let name = match optional_str(params, "name") {
        Some(value) => Some(clamp_text(&value, MAX_NAME_CHARS, "name")?),
        None => None,
    };
    let sort_order = params.get("sortOrder").and_then(Value::as_i64);
    let head_code = optional_str(params, "headCode");
    let avatar = optional_str(params, "avatar");
    let now = now();

    db.conn().execute(
        "UPDATE orchestration_departments SET
            name = COALESCE(?2, name),
            sort_order = COALESCE(?3, sort_order),
            head_code = COALESCE(?4, head_code),
            avatar = COALESCE(?5, avatar),
            updated_at = ?6
         WHERE id = ?1",
        params![id, name, sort_order, head_code, avatar, now],
    )?;

    audit_event(
        db,
        "orchestration_department_updated",
        json!({ "departmentId": id }),
    );

    let department = get_department(db, &id)?;
    Ok(json!({ "department": department }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    let affected = db.conn().execute(
        "DELETE FROM orchestration_departments WHERE id = ?1",
        params![id],
    )?;
    if affected == 0 {
        return Err(OrchestrationError::not_found("department not found"));
    }
    audit_event(
        db,
        "orchestration_department_deleted",
        json!({ "departmentId": id }),
    );
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_department(db: &Database, id: &str) -> Result<Department, OrchestrationError> {
    let department = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM orchestration_departments WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_department)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("department not found"))?;
    Ok(department)
}
