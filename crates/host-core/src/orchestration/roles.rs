use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{
    audit_event, clamp_text, now, optional_str, parse_config, require_str, ts, validate_code,
    validate_enum, Database, OrchestrationError, Role, MAX_NAME_CHARS,
};

const ALLOWED_STATUS: [&str; 3] = ["active", "paused", "draft"];
const ALLOWED_AUTONOMY: [&str; 3] = ["full_auto", "approval_for_risky", "approval_for_all"];

fn row_to_role(row: &rusqlite::Row<'_>) -> rusqlite::Result<Role> {
    let last_heartbeat: Option<i64> = row.get(10)?;
    Ok(Role {
        code: row.get(0)?,
        name: row.get(1)?,
        position_code: row.get(2)?,
        department: row.get(3)?,
        status: row.get(4)?,
        model_name: row.get(5)?,
        autonomy_level: row.get(6)?,
        reports_to: row.get(7)?,
        config_json: parse_config(row.get::<_, Option<String>>(8)?),
        last_heartbeat_at: last_heartbeat.map(ts),
        created_at: ts(row.get(9)?),
        updated_at: ts(row.get(11)?),
    })
}

const SELECT_COLS: &str = "code, name, position_code, department, status, model_name, autonomy_level, reports_to, config_json, created_at, last_heartbeat_at, updated_at";

pub fn list(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let department = optional_str(params, "department");
    let mut statement = match &department {
        Some(_) => db.conn().prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM orchestration_roles WHERE department = ?1 ORDER BY department ASC, name ASC"
        ))?,
        None => db.conn().prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM orchestration_roles ORDER BY department ASC, name ASC"
        ))?,
    };
    let roles = match department {
        Some(department) => statement
            .query_map(params![department], row_to_role)?
            .collect::<rusqlite::Result<Vec<_>>>()?,
        None => statement
            .query_map([], row_to_role)?
            .collect::<rusqlite::Result<Vec<_>>>()?,
    };
    Ok(json!({ "roles": roles }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let code = validate_code(require_str(params, "code")?)?;
    let name = clamp_text(require_str(params, "name")?, MAX_NAME_CHARS, "name")?;
    let position_code = optional_str(params, "positionCode").unwrap_or_default();
    let department = optional_str(params, "department").unwrap_or_default();
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("active"),
        &ALLOWED_STATUS,
        "status",
    )?;
    let model_name = optional_str(params, "modelName").unwrap_or_default();
    let autonomy_level = validate_enum(
        params
            .get("autonomyLevel")
            .and_then(Value::as_str)
            .unwrap_or("approval_for_all"),
        &ALLOWED_AUTONOMY,
        "autonomyLevel",
    )?;
    let reports_to = optional_str(params, "reportsTo").unwrap_or_default();
    let config_json = params
        .get("configJson")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let config_text = serde_json::to_string(&config_json)
        .map_err(|e| OrchestrationError::internal(e.to_string()))?;

    let now = now();
    db.conn()
        .execute(
            "INSERT INTO orchestration_roles
                (code, name, position_code, department, status, model_name, autonomy_level,
                 reports_to, config_json, last_heartbeat_at, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL, ?10, ?10)",
            params![
                code,
                name,
                position_code,
                department,
                status,
                model_name,
                autonomy_level,
                reports_to,
                config_text,
                now
            ],
        )
        .map_err(|error| {
            if error.to_string().contains("UNIQUE constraint failed") {
                OrchestrationError::invalid("role code already exists")
            } else {
                OrchestrationError::from(error)
            }
        })?;

    audit_event(
        db,
        "orchestration_role_created",
        json!({ "roleCode": code, "name": name, "status": status }),
    );

    let role = get_role(db, code)?;
    Ok(json!({ "role": role }))
}

pub fn update(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let code = validate_code(require_str(params, "code")?)?;
    get_role(db, code)?;

    let name = match optional_str(params, "name") {
        Some(value) => Some(clamp_text(&value, MAX_NAME_CHARS, "name")?),
        None => None,
    };
    let position_code = optional_str(params, "positionCode");
    let department = optional_str(params, "department");
    let status = match params.get("status").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_STATUS, "status")?),
        None => None,
    };
    let model_name = optional_str(params, "modelName");
    let autonomy_level = match params.get("autonomyLevel").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_AUTONOMY, "autonomyLevel")?),
        None => None,
    };
    let reports_to = optional_str(params, "reportsTo");
    let config_json = match params.get("configJson") {
        Some(value) => Some(
            serde_json::to_string(value)
                .map_err(|e| OrchestrationError::internal(e.to_string()))?,
        ),
        None => None,
    };

    let now = now();
    db.conn().execute(
        "UPDATE orchestration_roles SET
            name = COALESCE(?2, name),
            position_code = COALESCE(?3, position_code),
            department = COALESCE(?4, department),
            status = COALESCE(?5, status),
            model_name = COALESCE(?6, model_name),
            autonomy_level = COALESCE(?7, autonomy_level),
            reports_to = COALESCE(?8, reports_to),
            config_json = COALESCE(?9, config_json),
            updated_at = ?10
         WHERE code = ?1",
        params![
            code,
            name,
            position_code,
            department,
            status,
            model_name,
            autonomy_level,
            reports_to,
            config_json,
            now
        ],
    )?;

    audit_event(
        db,
        "orchestration_role_updated",
        json!({ "roleCode": code, "status": status }),
    );

    let role = get_role(db, code)?;
    Ok(json!({ "role": role }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let code = validate_code(require_str(params, "code")?)?;
    let affected = db.conn().execute(
        "DELETE FROM orchestration_roles WHERE code = ?1",
        params![code],
    )?;
    if affected == 0 {
        return Err(OrchestrationError::not_found("role not found"));
    }
    audit_event(
        db,
        "orchestration_role_deleted",
        json!({ "roleCode": code }),
    );
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_role(db: &Database, code: &str) -> Result<Role, OrchestrationError> {
    let role = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM orchestration_roles WHERE code = ?1"
        ))?
        .query_row(params![code], row_to_role)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("role not found"))?;
    Ok(role)
}
