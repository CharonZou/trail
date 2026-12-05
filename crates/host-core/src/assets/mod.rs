//! Asset center domain: profile, affect, experience, journal (reflection) and
//! benchmark (evaluation snapshot) modules.
//!
//! SQLite is owned exclusively by host-core; this module is the only writer.
//! The asset center surfaces read through the `assets.*` RPC surface and never
//! touch the database directly. Cross-entity references are weak (no CASCADE
//! FK): experience / benchmark rows reference tasks, sessions and runs by id.

pub mod affect;
pub mod benchmark;
pub mod experience;
pub mod journal;
pub mod profile;

#[cfg(test)]
mod tests;

use serde::Serialize;
use serde_json::{json, Value};

use crate::db::{ms_to_ts, now_ms, Database};

pub const SCHEMA: &str = include_str!("schema.sql");

/// Best-effort host audit record for an asset write. The mutation is already
/// committed; an audit write failure must not roll it back or surface to a
/// plugin.
pub(crate) fn audit_event(db: &Database, kind: &str, payload: Value) {
    let _ = crate::audit::append(db, kind, None, payload);
}

const MAX_TITLE_CHARS: usize = 200;
const MAX_BODY_CHARS: usize = 2_000;
const MAX_NOTE_CHARS: usize = 1_000;
const MAX_CODE_CHARS: usize = 64;

#[derive(Debug)]
pub struct AssetError {
    pub code: i64,
    pub kind: &'static str,
    pub message: String,
}

impl AssetError {
    fn invalid(message: impl Into<String>) -> Self {
        Self {
            code: 1002,
            kind: "INVALID_PARAMS",
            message: message.into(),
        }
    }

    fn not_found(message: impl Into<String>) -> Self {
        Self {
            code: 1007,
            kind: "NOT_FOUND",
            message: message.into(),
        }
    }

    fn internal(message: impl Into<String>) -> Self {
        Self {
            code: 1000,
            kind: "INTERNAL",
            message: message.into(),
        }
    }
}

impl From<anyhow::Error> for AssetError {
    fn from(error: anyhow::Error) -> Self {
        Self::internal(error.to_string())
    }
}

impl From<rusqlite::Error> for AssetError {
    fn from(error: rusqlite::Error) -> Self {
        Self::internal(error.to_string())
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub scope: String,
    pub project_path: String,
    pub subject_type: String,
    pub subject_code: String,
    pub title: String,
    pub basic_json: Value,
    pub preference_json: Value,
    pub habit_json: Value,
    pub summary: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Affect {
    pub id: String,
    pub scope: String,
    pub project_path: String,
    pub subject_type: String,
    pub subject_code: String,
    pub valence: String,
    pub intensity: i64,
    pub note: String,
    pub source_session_id: String,
    pub recorded_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Experience {
    pub id: String,
    pub project_path: String,
    pub title: String,
    pub body: String,
    pub source_task_id: String,
    pub source_session_id: String,
    pub tags_json: Value,
    pub reuse_count: i64,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Journal {
    pub id: String,
    pub project_path: String,
    pub period_start: Option<String>,
    pub period_end: Option<String>,
    pub summary: String,
    pub improvements_json: Value,
    pub related_experience_ids_json: Value,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Benchmark {
    pub id: String,
    pub project_path: String,
    pub module: String,
    pub metric_key: String,
    pub metric_label: String,
    pub score: Option<f64>,
    pub status: String,
    pub detail_json: Value,
    pub source_run_id: String,
    pub measured_at: String,
}

// --- shared parameter helpers ---------------------------------------------

pub(crate) fn require_str<'a>(params: &'a Value, key: &str) -> Result<&'a str, AssetError> {
    params
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| AssetError::invalid(format!("{key} required")))
}

pub(crate) fn optional_str(params: &Value, key: &str) -> Option<String> {
    params
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

pub(crate) fn clamp_text(
    value: impl AsRef<str>,
    max: usize,
    field: &str,
) -> Result<String, AssetError> {
    let trimmed = value.as_ref().trim();
    if trimmed.chars().count() > max {
        return Err(AssetError::invalid(format!("{field} is too long")));
    }
    Ok(trimmed.to_string())
}

pub(crate) fn validate_enum(
    value: &str,
    allowed: &[&str],
    field: &str,
) -> Result<String, AssetError> {
    let trimmed = value.trim();
    allowed
        .iter()
        .copied()
        .find(|&option| option == trimmed)
        .map(str::to_string)
        .ok_or_else(|| {
            AssetError::invalid(format!("{field} must be one of: {}", allowed.join(", ")))
        })
}

pub(crate) fn parse_config(stored: Option<String>) -> Value {
    stored
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .unwrap_or_else(|| json!({}))
}

pub(crate) fn now() -> i64 {
    now_ms()
}

pub(crate) fn ts(ms: i64) -> String {
    ms_to_ts(ms)
}

pub(crate) fn max_title() -> usize {
    MAX_TITLE_CHARS
}

pub(crate) fn max_body() -> usize {
    MAX_BODY_CHARS
}

pub(crate) fn max_note() -> usize {
    MAX_NOTE_CHARS
}

pub(crate) fn max_code() -> usize {
    MAX_CODE_CHARS
}

/// Internal host RPC dispatcher for the asset center. Stage A keeps this off
/// the plugin bridge allowlist; plugins do not reach asset tables directly.
pub fn handle(db: &Database, method: &str, params: &Value) -> Result<Value, AssetError> {
    match method {
        "assets.listProfiles" => profile::list(db, params),
        "assets.createProfile" => profile::create(db, params),
        "assets.updateProfile" => profile::update(db, params),
        "assets.deleteProfile" => profile::delete(db, params),
        "assets.listAffects" => affect::list(db, params),
        "assets.createAffect" => affect::create(db, params),
        "assets.deleteAffect" => affect::delete(db, params),
        "assets.listExperiences" => experience::list(db, params),
        "assets.createExperience" => experience::create(db, params),
        "assets.updateExperience" => experience::update(db, params),
        "assets.deleteExperience" => experience::delete(db, params),
        "assets.listJournals" => journal::list(db, params),
        "assets.createJournal" => journal::create(db, params),
        "assets.updateJournal" => journal::update(db, params),
        "assets.deleteJournal" => journal::delete(db, params),
        "assets.listBenchmarks" => benchmark::list(db, params),
        "assets.createBenchmark" => benchmark::create(db, params),
        "assets.deleteBenchmark" => benchmark::delete(db, params),
        other => Err(AssetError {
            code: 1003,
            kind: "METHOD_NOT_FOUND",
            message: format!("unknown asset method: {other}"),
        }),
    }
}
