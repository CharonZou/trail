use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, max_body, now, optional_str, parse_config, require_str, ts,
    AssetError, Database, Journal,
};

fn row_to_journal(row: &rusqlite::Row<'_>) -> rusqlite::Result<Journal> {
    let period_start: Option<i64> = row.get(3)?;
    let period_end: Option<i64> = row.get(4)?;
    Ok(Journal {
        id: row.get(0)?,
        project_path: row.get(1)?,
        period_start: period_start.map(ts),
        period_end: period_end.map(ts),
        summary: row.get(2)?,
        improvements_json: parse_config(row.get::<_, Option<String>>(5)?),
        related_experience_ids_json: parse_config(row.get::<_, Option<String>>(6)?),
        created_at: ts(row.get(7)?),
    })
}

const SELECT_COLS: &str = "id, project_path, summary, period_start, period_end, improvements_json, related_experience_ids_json, created_at";

fn serialize_array(value: Value, field: &str) -> Result<String, AssetError> {
    let array = match value {
        Value::Array(arr) => Value::Array(arr),
        Value::Null => json!([]),
        _ => return Err(AssetError::invalid(format!("{field} must be an array"))),
    };
    serde_json::to_string(&array).map_err(|e| AssetError::internal(e.to_string()))
}

pub fn list(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let project_path = optional_str(params, "projectPath");

    let mut sql = format!("SELECT {SELECT_COLS} FROM asset_journals WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if let Some(project_path) = &project_path {
        sql.push_str(" AND project_path = ?");
        binds.push(project_path.clone());
    }
    sql.push_str(" ORDER BY created_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let journals = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_journal)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "journals": journals }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let summary = clamp_text(
        optional_str(params, "summary").unwrap_or_default(),
        max_body(),
        "summary",
    )?;
    let project_path = optional_str(params, "projectPath").unwrap_or_default();
    let period_start = params.get("periodStart").and_then(Value::as_i64);
    let period_end = params.get("periodEnd").and_then(Value::as_i64);
    let improvements_json = serialize_array(
        params.get("improvements").cloned().unwrap_or(json!([])),
        "improvements",
    )?;
    let related_json = serialize_array(
        params
            .get("relatedExperienceIds")
            .cloned()
            .unwrap_or(json!([])),
        "relatedExperienceIds",
    )?;

    let id = Uuid::new_v4().to_string();
    let now = now();
    db.conn().execute(
        "INSERT INTO asset_journals
                (id, project_path, period_start, period_end, summary, improvements_json,
                 related_experience_ids_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            id,
            project_path,
            period_start,
            period_end,
            summary,
            improvements_json,
            related_json,
            now
        ],
    )?;

    audit_event(db, "asset_journal_created", json!({ "journalId": id }));

    let journal = get_journal(db, &id)?;
    Ok(json!({ "journal": journal }))
}

pub fn update(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let id = require_str(params, "id")?.to_string();
    get_journal(db, &id)?;

    let summary = match optional_str(params, "summary") {
        Some(value) => Some(clamp_text(&value, max_body(), "summary")?),
        None => None,
    };
    let project_path = optional_str(params, "projectPath");
    let period_start = params.get("periodStart").and_then(Value::as_i64);
    let period_end = params.get("periodEnd").and_then(Value::as_i64);
    let improvements_json = match params.get("improvements") {
        Some(value) => Some(serialize_array(value.clone(), "improvements")?),
        None => None,
    };
    let related_json = match params.get("relatedExperienceIds") {
        Some(value) => Some(serialize_array(value.clone(), "relatedExperienceIds")?),
        None => None,
    };

    db.conn().execute(
        "UPDATE asset_journals SET
            project_path = COALESCE(?2, project_path),
            period_start = COALESCE(?3, period_start),
            period_end = COALESCE(?4, period_end),
            summary = COALESCE(?5, summary),
            improvements_json = COALESCE(?6, improvements_json),
            related_experience_ids_json = COALESCE(?7, related_experience_ids_json)
         WHERE id = ?1",
        params![
            id,
            project_path,
            period_start,
            period_end,
            summary,
            improvements_json,
            related_json
        ],
    )?;

    audit_event(db, "asset_journal_updated", json!({ "journalId": id }));

    let journal = get_journal(db, &id)?;
    Ok(json!({ "journal": journal }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let id = require_str(params, "id")?.to_string();
    let affected = db
        .conn()
        .execute("DELETE FROM asset_journals WHERE id = ?1", params![id])?;
    if affected == 0 {
        return Err(AssetError::not_found("journal entry not found"));
    }
    audit_event(db, "asset_journal_deleted", json!({ "journalId": id }));
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_journal(db: &Database, id: &str) -> Result<Journal, AssetError> {
    let journal = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM asset_journals WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_journal)
        .optional()?
        .ok_or_else(|| AssetError::not_found("journal entry not found"))?;
    Ok(journal)
}
