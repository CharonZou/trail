use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{audit_event, now, optional_str, require_str, Database, OrchestrationError};

/// Resolve the session bound to an orchestration task, if one exists.
///
/// Internal execution hook (B2a): the host scheduler resolves a ready task to
/// its associated session before starting a turn. The RPC is reachable from the
/// host process directly; it is not opened to plugin views through the bridge
/// read allowlist in the first iteration.
pub fn session_for_task(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let task_id = require_str(params, "taskId")?.to_string();
    let session_id: Option<String> = db
        .conn()
        .prepare_cached(
            "SELECT session_id FROM orchestration_session_links
             WHERE task_id = ?1 ORDER BY created_at DESC LIMIT 1",
        )?
        .query_row(params![task_id], |row| row.get::<_, String>(0))
        .optional()?;
    Ok(json!({ "taskId": task_id, "sessionId": session_id }))
}

/// Bind an orchestration task to an active agent session.
///
/// The frontend opens (or reuses) a real session for a task, sends the task
/// brief as the opening prompt, then calls this hook so the scheduler can map
/// settled turns back to the owning task. The link is keyed by `session_id`;
/// rebinding the same session to another task replaces the prior row.
pub fn bind_task_session(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let task_id = require_str(params, "taskId")?.to_string();
    let session_id = require_str(params, "sessionId")?.to_string();
    let role_code = optional_str(params, "roleCode").unwrap_or_default();

    let task_exists: bool = db
        .conn()
        .prepare_cached("SELECT 1 FROM orchestration_tasks WHERE id = ?1")?
        .query_row(params![task_id], |row| row.get::<_, i64>(0))
        .optional()?
        .is_some();
    if !task_exists {
        return Err(OrchestrationError::not_found("task not found"));
    }

    // One task owns a single active session link. The table primary key is the
    // session id, so remove any prior link for this task before inserting the
    // replacement row.
    db.conn().execute(
        "DELETE FROM orchestration_session_links WHERE task_id = ?1",
        params![task_id],
    )?;
    db.conn().execute(
        "INSERT INTO orchestration_session_links
            (session_id, role_code, kind, task_id, created_at)
         VALUES (?1, ?2, 'task', ?3, ?4)",
        params![session_id, role_code, task_id, now()],
    )?;

    audit_event(
        db,
        "orchestration_task_session_bound",
        json!({ "taskId": task_id, "sessionId": session_id }),
    );

    Ok(json!({ "taskId": task_id, "sessionId": session_id }))
}

/// Resolve the orchestration task bound to a session, if one exists.
///
/// Reverse of [`session_for_task`]: the host scheduler's turn-settled callback
/// carries a `sessionId`, and maps it back to the owning task for status
/// write-back. An empty stored `task_id` counts as unbound.
pub fn task_for_session(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let session_id = require_str(params, "sessionId")?.to_string();
    let raw: Option<String> = db
        .conn()
        .prepare_cached("SELECT task_id FROM orchestration_session_links WHERE session_id = ?1")?
        .query_row(params![session_id], |row| row.get::<_, String>(0))
        .optional()?;
    let task_id = raw.filter(|value| !value.is_empty());
    Ok(json!({ "sessionId": session_id, "taskId": task_id }))
}
