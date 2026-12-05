use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, max_body, max_title, now, optional_str, parse_config, require_str, ts,
    validate_enum, AssetError, Database, Experience,
};

const ALLOWED_STATUS: [&str; 2] = ["active", "archived"];

fn row_to_experience(row: &rusqlite::Row<'_>) -> rusqlite::Result<Experience> {
    Ok(Experience {
        id: row.get(0)?,
        project_path: row.get(1)?,
        title: row.get(2)?,
        body: row.get(3)?,
        source_task_id: row.get(4)?,
        source_session_id: row.get(5)?,
        tags_json: parse_config(row.get::<_, Option<String>>(6)?),
        reuse_count: row.get(7)?,
        status: row.get(8)?,
        created_at: ts(row.get(9)?),
        updated_at: ts(row.get(10)?),
    })
}

const SELECT_COLS: &str = "id, project_path, title, body, source_task_id, source_session_id, tags_json, reuse_count, status, created_at, updated_at";

fn serialize_tags(value: Value) -> Result<String, AssetError> {
    let tags = match value {
        Value::Array(arr) => Value::Array(arr),
        Value::Null => json!([]),
        _ => return Err(AssetError::invalid("tags must be an array")),
    };
    serde_json::to_string(&tags).map_err(|e| AssetError::internal(e.to_string()))
}

pub fn list(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let project_path = optional_str(params, "projectPath");
    let status = optional_str(params, "status");

    let mut sql = format!("SELECT {SELECT_COLS} FROM asset_experiences WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if let Some(project_path) = &project_path {
        sql.push_str(" AND project_path = ?");
        binds.push(project_path.clone());
    }
    if let Some(status) = &status {
        sql.push_str(" AND status = ?");
        binds.push(status.clone());
    }
    sql.push_str(" ORDER BY updated_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let experiences = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_experience)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "experiences": experiences }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let title = clamp_text(require_str(params, "title")?, max_title(), "title")?;
    let body = clamp_text(
        optional_str(params, "body").unwrap_or_default(),
        max_body(),
        "body",
    )?;
    let project_path = optional_str(params, "projectPath").unwrap_or_default();
    let source_task_id = optional_str(params, "sourceTaskId").unwrap_or_default();
    let source_session_id = optional_str(params, "sourceSessionId").unwrap_or_default();
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("active"),
        &ALLOWED_STATUS,
        "status",
    )?;
    let tags_json = serialize_tags(params.get("tags").cloned().unwrap_or(json!([])))?;

    let id = Uuid::new_v4().to_string();
    let now = now();
    db.conn().execute(
        "INSERT INTO asset_experiences
                (id, project_path, title, body, source_task_id, source_session_id, tags_json,
                 reuse_count, status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?9)",
        params![
            id,
            project_path,
            title,
            body,
            source_task_id,
            source_session_id,
            tags_json,
            status,
            now
        ],
    )?;

    audit_event(
        db,
        "asset_experience_created",
        json!({ "experienceId": id, "title": title }),
    );

    let experience = get_experience(db, &id)?;
    Ok(json!({ "experience": experience }))
}

pub fn update(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let id = require_str(params, "id")?.to_string();
    get_experience(db, &id)?;

    let title = match optional_str(params, "title") {
        Some(value) => Some(clamp_text(&value, max_title(), "title")?),
        None => None,
    };
    let body = match optional_str(params, "body") {
        Some(value) => Some(clamp_text(&value, max_body(), "body")?),
        None => None,
    };
    let project_path = optional_str(params, "projectPath");
    let source_task_id = optional_str(params, "sourceTaskId");
    let source_session_id = optional_str(params, "sourceSessionId");
    let status = match params.get("status").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_STATUS, "status")?),
        None => None,
    };
    let tags_json = match params.get("tags") {
        Some(value) => Some(serialize_tags(value.clone())?),
        None => None,
    };
    let reuse_count = params.get("reuseCount").and_then(Value::as_i64);

    let now = now();
    db.conn().execute(
        "UPDATE asset_experiences SET
            title = COALESCE(?2, title),
            body = COALESCE(?3, body),
            project_path = COALESCE(?4, project_path),
            source_task_id = COALESCE(?5, source_task_id),
            source_session_id = COALESCE(?6, source_session_id),
            tags_json = COALESCE(?7, tags_json),
            reuse_count = COALESCE(?8, reuse_count),
            status = COALESCE(?9, status),
            updated_at = ?10
         WHERE id = ?1",
        params![
            id,
            title,
            body,
            project_path,
            source_task_id,
            source_session_id,
            tags_json,
            reuse_count,
            status,
            now
        ],
    )?;

    audit_event(
        db,
        "asset_experience_updated",
        json!({ "experienceId": id }),
    );

    let experience = get_experience(db, &id)?;
    Ok(json!({ "experience": experience }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let id = require_str(params, "id")?.to_string();
    let affected = db
        .conn()
        .execute("DELETE FROM asset_experiences WHERE id = ?1", params![id])?;
    if affected == 0 {
        return Err(AssetError::not_found("experience not found"));
    }
    audit_event(
        db,
        "asset_experience_deleted",
        json!({ "experienceId": id }),
    );
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_experience(db: &Database, id: &str) -> Result<Experience, AssetError> {
    let experience = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM asset_experiences WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_experience)
        .optional()?
        .ok_or_else(|| AssetError::not_found("experience not found"))?;
    Ok(experience)
}
