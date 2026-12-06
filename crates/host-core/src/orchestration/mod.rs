//! Orchestration domain: roles/positions, departments, tasks and approval
//! gates (schema v30).
//!
//! SQLite is owned exclusively by host-core; this module is the only writer.
//! The orchestration workbench plugin reads through the `orchestration.*` RPC
//! surface and never touches the database directly. Cross-entity references are
//! weak (no CASCADE FK): a role/department is reaped explicitly, and task /
//! approval history is retained for review.

pub mod approvals;
pub mod automation;
pub mod channels;
pub mod departments;
pub mod links;
pub mod roles;
pub mod tasks;
pub mod workflow;

#[cfg(test)]
mod tests;

use serde::Serialize;
use serde_json::{json, Value};

use crate::db::{ms_to_ts, now_ms, Database};
use crate::secrets::SecretStore;

pub const SCHEMA: &str = include_str!("schema.sql");

const MAX_NAME_CHARS: usize = 120;
const MAX_TITLE_CHARS: usize = 200;
const MAX_DESCRIPTION_CHARS: usize = 2_000;
const MAX_COMMENT_CHARS: usize = 1_000;
const MAX_CODE_CHARS: usize = 64;

#[derive(Debug)]
pub struct OrchestrationError {
    pub code: i64,
    pub kind: &'static str,
    pub message: String,
}

impl OrchestrationError {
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

impl From<anyhow::Error> for OrchestrationError {
    fn from(error: anyhow::Error) -> Self {
        Self::internal(error.to_string())
    }
}

impl From<rusqlite::Error> for OrchestrationError {
    fn from(error: rusqlite::Error) -> Self {
        Self::internal(error.to_string())
    }
}

/// Best-effort host audit record for an orchestration write that runs outside
/// an explicit transaction. The mutation is already committed; an audit write
/// failure must not roll it back or surface to the plugin. Approvals instead
/// use `audit::append_tx` inside their transaction so the decision and its
/// record commit or roll back together.
pub(crate) fn audit_event(db: &Database, kind: &str, payload: Value) {
    let _ = crate::audit::append(db, kind, None, payload);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Role {
    pub code: String,
    pub name: String,
    pub position_code: String,
    pub department: String,
    pub status: String,
    pub model_name: String,
    pub autonomy_level: String,
    pub reports_to: String,
    pub config_json: Value,
    pub last_heartbeat_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Department {
    pub id: String,
    pub name: String,
    pub sort_order: i64,
    pub head_code: String,
    pub avatar: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub role_code: String,
    pub title: String,
    pub description: String,
    pub source: String,
    pub status: String,
    pub risk_level: String,
    pub assigned_to: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Approval {
    pub id: String,
    pub task_id: String,
    pub role_code: String,
    pub channel: String,
    pub status: String,
    pub decided_by: String,
    pub decided_at: Option<String>,
    pub comment: String,
    pub rejection_reason: String,
    pub expires_at: Option<String>,
    pub escalation_level: i64,
    pub escalation_path: Value,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Workflow {
    pub id: String,
    pub name: String,
    pub description: String,
    pub trigger_type: String,
    pub status: String,
    pub nodes_json: Value,
    pub config_json: Value,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowRun {
    pub id: String,
    pub workflow_id: String,
    pub trigger_source: String,
    pub status: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub result_json: Value,
    pub error_message: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Automation {
    pub id: String,
    pub name: String,
    pub description: String,
    pub trigger_expr: String,
    pub action_json: Value,
    pub status: String,
    pub enabled: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRun {
    pub id: String,
    pub automation_id: String,
    pub status: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub result_json: Value,
    pub error_message: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Channel {
    pub id: String,
    #[serde(rename = "type")]
    pub channel_type: String,
    pub name: String,
    pub app_id: String,
    pub credential_ref: String,
    pub default_chat_id: String,
    pub role_roster_json: Value,
    pub status: String,
    pub enabled: bool,
    pub config_json: Value,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelRun {
    pub id: String,
    pub channel_id: String,
    pub direction: String,
    pub role_code: String,
    pub session_id: String,
    pub status: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub result_json: Value,
    pub error_message: String,
    pub created_at: String,
}

pub fn handle(
    db: &Database,
    secrets: &SecretStore,
    method: &str,
    params: &Value,
) -> Result<Value, OrchestrationError> {
    match method {
        "orchestration.listRoles" => roles::list(db, params),
        "orchestration.createRole" => roles::create(db, params),
        "orchestration.updateRole" => roles::update(db, params),
        "orchestration.deleteRole" => roles::delete(db, params),
        "orchestration.listDepartments" => departments::list(db),
        "orchestration.createDepartment" => departments::create(db, params),
        "orchestration.updateDepartment" => departments::update(db, params),
        "orchestration.deleteDepartment" => departments::delete(db, params),
        "orchestration.listTasks" => tasks::list(db, params),
        "orchestration.createTask" => tasks::create(db, params),
        "orchestration.updateTask" => tasks::update(db, params),
        "orchestration.deleteTask" => tasks::delete(db, params),
        "orchestration.getTaskSession" => links::session_for_task(db, params),
        "orchestration.bindTaskSession" => links::bind_task_session(db, params),
        "orchestration.getSessionTask" => links::task_for_session(db, params),
        "orchestration.listApprovals" => approvals::list(db, params),
        "orchestration.createApproval" => approvals::create(db, params),
        "orchestration.decideApproval" => approvals::decide(db, params),
        "orchestration.escalateApproval" => approvals::escalate(db, params),
        "orchestration.sweepApprovals" => approvals::sweep(db, params),
        "orchestration.listWorkflows" => workflow::list(db, params),
        "orchestration.createWorkflow" => workflow::create(db, params),
        "orchestration.updateWorkflow" => workflow::update(db, params),
        "orchestration.deleteWorkflow" => workflow::delete(db, params),
        "orchestration.listWorkflowRuns" => workflow::list_runs(db, params),
        "orchestration.createWorkflowRun" => workflow::create_run(db, params),
        "orchestration.triggerWorkflow" => workflow::trigger(db, params),
        "orchestration.finishWorkflowRun" => workflow::finish_run(db, params),
        "orchestration.listAutomations" => automation::list(db, params),
        "orchestration.createAutomation" => automation::create(db, params),
        "orchestration.updateAutomation" => automation::update(db, params),
        "orchestration.deleteAutomation" => automation::delete(db, params),
        "orchestration.listAutomationRuns" => automation::list_runs(db, params),
        "orchestration.createAutomationRun" => automation::create_run(db, params),
        "orchestration.triggerAutomation" => automation::trigger(db, params),
        "orchestration.listChannels" => channels::list(db, params),
        "orchestration.createChannel" => channels::create(db, secrets, params),
        "orchestration.updateChannel" => channels::update(db, secrets, params),
        "orchestration.deleteChannel" => channels::delete(db, secrets, params),
        "orchestration.getChannelSecret" => channels::get_secret(db, secrets, params),
        "orchestration.listChannelRuns" => channels::list_runs(db, params),
        "orchestration.createChannelRun" => channels::create_run(db, params),
        other => Err(OrchestrationError {
            code: 1003,
            kind: "METHOD_NOT_FOUND",
            message: format!("unknown orchestration method: {other}"),
        }),
    }
}

// --- shared parameter helpers ---------------------------------------------

fn require_str<'a>(params: &'a Value, key: &str) -> Result<&'a str, OrchestrationError> {
    params
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| OrchestrationError::invalid(format!("{key} required")))
}

fn optional_str(params: &Value, key: &str) -> Option<String> {
    params
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

fn clamp_text(value: &str, max: usize, field: &str) -> Result<String, OrchestrationError> {
    let trimmed = value.trim();
    if trimmed.chars().count() > max {
        return Err(OrchestrationError::invalid(format!("{field} is too long")));
    }
    Ok(trimmed.to_string())
}

fn validate_code(value: &str) -> Result<&str, OrchestrationError> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MAX_CODE_CHARS {
        return Err(OrchestrationError::invalid("code is required and too long"));
    }
    let valid = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-');
    if !valid || !trimmed.chars().next().unwrap().is_ascii_alphanumeric() {
        return Err(OrchestrationError::invalid(
            "code must start with a letter or digit and contain only letters, digits, '.', '_', '-'",
        ));
    }
    Ok(trimmed)
}

fn validate_enum(value: &str, allowed: &[&str], field: &str) -> Result<String, OrchestrationError> {
    let trimmed = value.trim();
    allowed
        .iter()
        .copied()
        .find(|&option| option == trimmed)
        .map(str::to_string)
        .ok_or_else(|| {
            OrchestrationError::invalid(format!("{field} must be one of: {}", allowed.join(", ")))
        })
}

/// Parse a stored JSON text back into a value, falling back to an empty object
/// when the stored row is missing or corrupt.
fn parse_config(stored: Option<String>) -> Value {
    stored
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .unwrap_or_else(|| json!({}))
}

fn now() -> i64 {
    now_ms()
}

fn ts(ms: i64) -> String {
    ms_to_ts(ms)
}
