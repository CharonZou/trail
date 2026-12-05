use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, max_code, max_title, now, optional_str, parse_config, require_str, ts,
    validate_enum, AssetError, Benchmark, Database,
};

const ALLOWED_MODULE: [&str; 4] = ["quality", "performance", "security", "business"];
const ALLOWED_STATUS: [&str; 3] = ["pass", "warn", "fail"];

fn row_to_benchmark(row: &rusqlite::Row<'_>) -> rusqlite::Result<Benchmark> {
    Ok(Benchmark {
        id: row.get(0)?,
        project_path: row.get(1)?,
        module: row.get(2)?,
        metric_key: row.get(3)?,
        metric_label: row.get(4)?,
        score: row.get(5)?,
        status: row.get(6)?,
        detail_json: parse_config(row.get::<_, Option<String>>(7)?),
        source_run_id: row.get(8)?,
        measured_at: ts(row.get(9)?),
    })
}

const SELECT_COLS: &str = "id, project_path, module, metric_key, metric_label, score, status, detail_json, source_run_id, measured_at";

pub fn list(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let project_path = optional_str(params, "projectPath");
    let module = optional_str(params, "module");
    let status = optional_str(params, "status");

    let mut sql = format!("SELECT {SELECT_COLS} FROM asset_benchmarks WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if let Some(project_path) = &project_path {
        sql.push_str(" AND project_path = ?");
        binds.push(project_path.clone());
    }
    if let Some(module) = &module {
        sql.push_str(" AND module = ?");
        binds.push(module.clone());
    }
    if let Some(status) = &status {
        sql.push_str(" AND status = ?");
        binds.push(status.clone());
    }
    sql.push_str(" ORDER BY measured_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let benchmarks = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_benchmark)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "benchmarks": benchmarks }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let metric_key = clamp_text(require_str(params, "metricKey")?, max_code(), "metricKey")?;
    let metric_label = clamp_text(
        optional_str(params, "metricLabel").unwrap_or_default(),
        max_title(),
        "metricLabel",
    )?;
    let project_path = optional_str(params, "projectPath").unwrap_or_default();
    let module = validate_enum(
        params
            .get("module")
            .and_then(Value::as_str)
            .unwrap_or("quality"),
        &ALLOWED_MODULE,
        "module",
    )?;
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("warn"),
        &ALLOWED_STATUS,
        "status",
    )?;
    let score = params.get("score").and_then(Value::as_f64);
    let source_run_id = optional_str(params, "sourceRunId").unwrap_or_default();
    let detail_json = params
        .get("detailJson")
        .cloned()
        .filter(|value| value.is_object())
        .unwrap_or_else(|| json!({}));
    let detail_text =
        serde_json::to_string(&detail_json).map_err(|e| AssetError::internal(e.to_string()))?;

    let id = Uuid::new_v4().to_string();
    let now = now();
    db.conn().execute(
        "INSERT INTO asset_benchmarks
                (id, project_path, module, metric_key, metric_label, score, status, detail_json,
                 source_run_id, measured_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            project_path,
            module,
            metric_key,
            metric_label,
            score,
            status,
            detail_text,
            source_run_id,
            now
        ],
    )?;

    audit_event(
        db,
        "asset_benchmark_created",
        json!({ "benchmarkId": id, "module": module, "metricKey": metric_key }),
    );

    let benchmark = get_benchmark(db, &id)?;
    Ok(json!({ "benchmark": benchmark }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, AssetError> {
    let id = require_str(params, "id")?.to_string();
    let affected = db
        .conn()
        .execute("DELETE FROM asset_benchmarks WHERE id = ?1", params![id])?;
    if affected == 0 {
        return Err(AssetError::not_found("benchmark entry not found"));
    }
    audit_event(db, "asset_benchmark_deleted", json!({ "benchmarkId": id }));
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_benchmark(db: &Database, id: &str) -> Result<Benchmark, AssetError> {
    let benchmark = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM asset_benchmarks WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_benchmark)
        .optional()?
        .ok_or_else(|| AssetError::not_found("benchmark entry not found"))?;
    Ok(benchmark)
}
