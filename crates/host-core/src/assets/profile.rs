use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, max_body, max_title, now, optional_str, parse_config, require_str, ts,
    validate_enum, AssetError, Database, Profile,
};

const ALLOWED_SCOPE: [&str; 2] = ["global", "project"];
const ALLOWED_SUBJECT_TYPE: [&str; 2] = ["user", "role"];

fn row_to_profile(row: &rusqlite::Row<'_>) -> rusqlite::Result<Profile> {
    Ok(Profile {
        id: row.get(0)?,
        scope: row.get(1)?,
        project_path: row.get(2)?,
        subject_type: row.get(3)?,
        subject_code: row.get(4)?,
        title: row.get(5)?,
        basic_json: parse_config(row.get::<_, Option<String>>(6)?),
        preference_json: parse_config(row.get::<_, Option<String>>(7)?),
        habit_json: parse_config(row.get::<_, Option<String>>(8)?),
        summary: row.get(9)?,
        created_at: ts(row.get(10)?),
        updated_at: ts(row.get(11)?),
    })
}

const SELECT_COLS: &str = "id, scope, project_path, subject_type, subject_code, title, basic_json, preference_json, habit_json, summary, created_at, updated_at";

fn json_object(params: &Value, key: &str) -> Value {
    params
        .get(key)
        .cloned()
        .filter(|value| value.is_object())
        .unwrap_or_else(|| json!({}))
}

fn serialize(value: &Value) -> Result<String, AssetError> {
    serde_json::to_string(value).map_err(|e| AssetError::internal(e.to_string()))
}

pub fn list(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let scope = optional_str(params, "scope");
    let project_path = optional_str(params, "projectPath");
    let subject_type = optional_str(params, "subjectType");
    let subject_code = optional_str(params, "subjectCode");

    let mut sql = format!("SELECT {SELECT_COLS} FROM asset_profiles WHERE 1=1");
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
    sql.push_str(" ORDER BY updated_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let profiles = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_profile)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "profiles": profiles }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let title = clamp_text(require_str(params, "title")?, max_title(), "title")?;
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
    let summary = clamp_text(
        optional_str(params, "summary").unwrap_or_default(),
        max_body(),
        "summary",
    )?;
    let basic_json = serialize(&json_object(params, "basicJson"))?;
    let preference_json = serialize(&json_object(params, "preferenceJson"))?;
    let habit_json = serialize(&json_object(params, "habitJson"))?;

    let id = Uuid::new_v4().to_string();
    let now = now();
    db.conn()
        .execute(
            "INSERT INTO asset_profiles
                (id, scope, project_path, subject_type, subject_code, title, basic_json,
                 preference_json, habit_json, summary, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
            params![
                id,
                scope,
                project_path,
                subject_type,
                subject_code,
                title,
                basic_json,
                preference_json,
                habit_json,
                summary,
                now
            ],
        )
        .map_err(|error| {
            if error.to_string().contains("UNIQUE constraint failed") {
                AssetError::invalid("profile for this subject already exists")
            } else {
                AssetError::from(error)
            }
        })?;

    audit_event(
        db,
        "asset_profile_created",
        json!({ "profileId": id, "subjectType": subject_type, "subjectCode": subject_code }),
    );

    let profile = get_profile(db, &id)?;
    Ok(json!({ "profile": profile }))
}

pub fn update(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let id = require_str(params, "id")?.to_string();
    get_profile(db, &id)?;

    let title = match optional_str(params, "title") {
        Some(value) => Some(clamp_text(&value, max_title(), "title")?),
        None => None,
    };
    let scope = match params.get("scope").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_SCOPE, "scope")?),
        None => None,
    };
    let project_path = optional_str(params, "projectPath");
    let subject_type = match params.get("subjectType").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_SUBJECT_TYPE, "subjectType")?),
        None => None,
    };
    let subject_code = optional_str(params, "subjectCode");
    let summary = match optional_str(params, "summary") {
        Some(value) => Some(clamp_text(&value, max_body(), "summary")?),
        None => None,
    };
    let basic_json = match params.get("basicJson") {
        Some(value) => Some(serialize(value)?),
        None => None,
    };
    let preference_json = match params.get("preferenceJson") {
        Some(value) => Some(serialize(value)?),
        None => None,
    };
    let habit_json = match params.get("habitJson") {
        Some(value) => Some(serialize(value)?),
        None => None,
    };

    let now = now();
    db.conn().execute(
        "UPDATE asset_profiles SET
            title = COALESCE(?2, title),
            scope = COALESCE(?3, scope),
            project_path = COALESCE(?4, project_path),
            subject_type = COALESCE(?5, subject_type),
            subject_code = COALESCE(?6, subject_code),
            basic_json = COALESCE(?7, basic_json),
            preference_json = COALESCE(?8, preference_json),
            habit_json = COALESCE(?9, habit_json),
            summary = COALESCE(?10, summary),
            updated_at = ?11
         WHERE id = ?1",
        params![
            id,
            title,
            scope,
            project_path,
            subject_type,
            subject_code,
            basic_json,
            preference_json,
            habit_json,
            summary,
            now
        ],
    )?;

    audit_event(db, "asset_profile_updated", json!({ "profileId": id }));

    let profile = get_profile(db, &id)?;
    Ok(json!({ "profile": profile }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let id = require_str(params, "id")?.to_string();
    let affected = db
        .conn()
        .execute("DELETE FROM asset_profiles WHERE id = ?1", params![id])?;
    if affected == 0 {
        return Err(AssetError::not_found("profile not found"));
    }
    audit_event(db, "asset_profile_deleted", json!({ "profileId": id }));
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_profile(db: &Database, id: &str) -> Result<Profile, AssetError> {
    let profile = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM asset_profiles WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_profile)
        .optional()?
        .ok_or_else(|| AssetError::not_found("profile not found"))?;
    Ok(profile)
}
