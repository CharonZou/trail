use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, max_note, now, optional_str, require_str, ts, validate_enum, Affect,
    AssetError, Database,
};

const ALLOWED_SCOPE: [&str; 2] = ["global", "project"];
const ALLOWED_SUBJECT_TYPE: [&str; 2] = ["user", "role"];
const ALLOWED_VALENCE: [&str; 3] = ["positive", "neutral", "negative"];

fn row_to_affect(row: &rusqlite::Row<'_>) -> rusqlite::Result<Affect> {
    Ok(Affect {
        id: row.get(0)?,
        scope: row.get(1)?,
        project_path: row.get(2)?,
        subject_type: row.get(3)?,
        subject_code: row.get(4)?,
        valence: row.get(5)?,
        intensity: row.get(6)?,
        note: row.get(7)?,
        source_session_id: row.get(8)?,
        recorded_at: ts(row.get(9)?),
    })
}

const SELECT_COLS: &str = "id, scope, project_path, subject_type, subject_code, valence, intensity, note, source_session_id, recorded_at";

fn parse_intensity(value: Option<&Value>) -> Result<i64, AssetError> {
    let raw = value.and_then(Value::as_i64).unwrap_or(3);
    if !(1..=5).contains(&raw) {
        return Err(AssetError::invalid("intensity must be between 1 and 5"));
    }
    Ok(raw)
}

pub fn list(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let scope = optional_str(params, "scope");
    let project_path = optional_str(params, "projectPath");
    let subject_type = optional_str(params, "subjectType");
    let subject_code = optional_str(params, "subjectCode");
    let valence = optional_str(params, "valence");

    let mut sql = format!("SELECT {SELECT_COLS} FROM asset_affects WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if let Some(scope) = &scope {
        sql.push_str(" AND scope = ?");
        binds.push(scope.clone());
    }
    if let Some(project_path) = &project_path {
        sql.push_str(" AND project_path = ?");
        binds.push(project_path.clone());
    }
    if let Some(subject_type) = &subject_type {
        sql.push_str(" AND subject_type = ?");
        binds.push(subject_type.clone());
    }
    if let Some(subject_code) = &subject_code {
        sql.push_str(" AND subject_code = ?");
        binds.push(subject_code.clone());
    }
    if let Some(valence) = &valence {
        sql.push_str(" AND valence = ?");
        binds.push(valence.clone());
    }
    sql.push_str(" ORDER BY recorded_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let affects = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_affect)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "affects": affects }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let scope = validate_enum(
        params
            .get("scope")
            .and_then(Value::as_str)
            .unwrap_or("project"),
        &ALLOWED_SCOPE,
        "scope",
    )?;
    let project_path = optional_str(params, "projectPath").unwrap_or_default();
    let subject_type = validate_enum(
        params
            .get("subjectType")
            .and_then(Value::as_str)
            .unwrap_or("user"),
        &ALLOWED_SUBJECT_TYPE,
        "subjectType",
    )?;
    let subject_code = optional_str(params, "subjectCode").unwrap_or_default();
    let valence = validate_enum(
        params
            .get("valence")
            .and_then(Value::as_str)
            .unwrap_or("neutral"),
        &ALLOWED_VALENCE,
        "valence",
    )?;
    let intensity = parse_intensity(params.get("intensity"))?;
    let note = clamp_text(
        optional_str(params, "note").unwrap_or_default(),
        max_note(),
        "note",
    )?;
    let source_session_id = optional_str(params, "sourceSessionId").unwrap_or_default();

    let id = Uuid::new_v4().to_string();
    let now = now();
    db.conn().execute(
        "INSERT INTO asset_affects
                (id, scope, project_path, subject_type, subject_code, valence, intensity,
                 note, source_session_id, recorded_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            scope,
            project_path,
            subject_type,
            subject_code,
            valence,
            intensity,
            note,
            source_session_id,
            now
        ],
    )?;

    audit_event(
        db,
        "asset_affect_created",
        json!({ "affectId": id, "subjectType": subject_type, "subjectCode": subject_code }),
    );

    let affect = get_affect(db, &id)?;
    Ok(json!({ "affect": affect }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let id = require_str(params, "id")?.to_string();
    let affected = db
        .conn()
        .execute("DELETE FROM asset_affects WHERE id = ?1", params![id])?;
    if affected == 0 {
        return Err(AssetError::not_found("affect entry not found"));
    }
    audit_event(db, "asset_affect_deleted", json!({ "affectId": id }));
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_affect(db: &Database, id: &str) -> Result<Affect, AssetError> {
    let affect = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM asset_affects WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_affect)
        .optional()?
        .ok_or_else(|| AssetError::not_found("affect entry not found"))?;
    Ok(affect)
}
