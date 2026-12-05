use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::audit;

use super::{
    clamp_text, now, optional_str, parse_config, require_str, ts, validate_code, validate_enum,
    Approval, Database, OrchestrationError, MAX_COMMENT_CHARS,
};

const ALLOWED_CHANNEL: [&str; 7] = [
    "desktop", "feishu", "wecom", "dingtalk", "slack", "telegram", "other",
];

/// Maximum number of escalation hops a gate may be raised through before it
/// must be decided, rejected or expired.
const MAX_ESCALATION_LEVEL: i64 = 3;

fn row_to_approval(row: &rusqlite::Row<'_>) -> rusqlite::Result<Approval> {
    let decided_at: Option<i64> = row.get(7)?;
    let expires_at: Option<i64> = row.get(9)?;
    let escalation_level: i64 = row.get(10)?;
    let escalation_path = parse_config(row.get(11)?);
    Ok(Approval {
        id: row.get(0)?,
        task_id: row.get(1)?,
        role_code: row.get(2)?,
        channel: row.get(3)?,
        status: row.get(4)?,
        decided_by: row.get(5)?,
        decided_at: decided_at.map(ts),
        comment: row.get(6)?,
        rejection_reason: row.get(8)?,
        expires_at: expires_at.map(ts),
        escalation_level,
        escalation_path,
        created_at: ts(row.get(12)?),
        updated_at: ts(row.get(13)?),
    })
}

const SELECT_COLS: &str = "id, task_id, role_code, channel, status, decided_by, comment, decided_at, rejection_reason, expires_at, escalation_level, escalation_path, created_at, updated_at";

pub fn list(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    expire_pending(db)?;
    let status = optional_str(params, "status");
    let role_code = optional_str(params, "roleCode");

    let mut sql = format!("SELECT {SELECT_COLS} FROM orchestration_approvals WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if status.is_some() {
        sql.push_str(" AND status = ?");
        binds.push(status.as_deref().unwrap().to_string());
    }
    if role_code.is_some() {
        sql.push_str(" AND role_code = ?");
        binds.push(role_code.as_deref().unwrap().to_string());
    }
    sql.push_str(" ORDER BY created_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let approvals = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_approval)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "approvals": approvals }))
}

fn task_exists(conn: &rusqlite::Connection, id: &str) -> Result<bool, OrchestrationError> {
    let count: i64 = conn
        .prepare_cached("SELECT COUNT(*) FROM orchestration_tasks WHERE id = ?1")?
        .query_row(params![id], |row| row.get(0))?;
    Ok(count > 0)
}

pub fn create(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let task_id = require_str(params, "taskId")?.to_string();
    let role_code = require_str(params, "roleCode")?.to_string();
    let channel = validate_enum(
        params
            .get("channel")
            .and_then(Value::as_str)
            .unwrap_or("desktop"),
        &ALLOWED_CHANNEL,
        "channel",
    )?;
    let comment_raw = optional_str(params, "comment").unwrap_or_default();
    let comment = clamp_text(&comment_raw, MAX_COMMENT_CHARS, "comment")?;
    let now = now();
    let expires_at = match params.get("expiresAt").and_then(Value::as_i64) {
        Some(deadline) if deadline <= now => {
            return Err(OrchestrationError::invalid(
                "expiresAt must be in the future",
            ));
        }
        Some(deadline) => Some(deadline),
        None => None,
    };
    let id = Uuid::new_v4().to_string();

    let tx = db.conn().unchecked_transaction()?;
    if !task_exists(&tx, &task_id)? {
        return Err(OrchestrationError::not_found("task not found"));
    }
    tx.execute(
        "INSERT INTO orchestration_approvals
                (id, task_id, role_code, channel, status, decided_by, decided_at, comment,
                 rejection_reason, expires_at, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 'pending', '', NULL, ?5, '', ?7, ?6, ?6)",
        params![id, task_id, role_code, channel, comment, now, expires_at],
    )?;
    // Opening an approval gate moves the task out of proposal into review.
    tx.execute(
        "UPDATE orchestration_tasks SET status = 'pending_approval', updated_at = ?2 WHERE id = ?1",
        params![task_id, now],
    )?;
    audit::append_tx(
        &tx,
        "orchestration_approval_created",
        None,
        json!({
            "approvalId": id,
            "taskId": task_id,
            "roleCode": role_code,
            "channel": channel
        }),
    )?;
    tx.commit()?;

    let approval = get_approval(db, &id)?;
    Ok(json!({ "approval": approval }))
}

pub fn decide(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    expire_pending(db)?;
    let id = require_str(params, "id")?.to_string();
    let existing = get_approval(db, &id)?;
    if existing.status != "pending" {
        return Err(OrchestrationError::invalid(
            "approval is already decided and cannot be re-decided",
        ));
    }

    let decision = validate_enum(
        require_str(params, "decision")?,
        &["approved", "rejected"],
        "decision",
    )?;
    let decided_by = optional_str(params, "decidedBy").unwrap_or_default();
    let comment_raw = optional_str(params, "comment").unwrap_or_default();
    let comment = clamp_text(&comment_raw, MAX_COMMENT_CHARS, "comment")?;
    let rejection_raw = optional_str(params, "rejectionReason").unwrap_or_default();
    let rejection_reason = clamp_text(&rejection_raw, MAX_COMMENT_CHARS, "rejectionReason")?;
    let now = now();

    let tx = db.conn().unchecked_transaction()?;
    tx.execute(
        "UPDATE orchestration_approvals SET
            status = ?2,
            decided_by = ?3,
            decided_at = ?4,
            comment = ?5,
            rejection_reason = ?6,
            updated_at = ?4
         WHERE id = ?1",
        params![id, decision, decided_by, now, comment, rejection_reason],
    )?;
    // Mirror the decision onto the owning task. Terminal task states are not
    // overridden by a later approval verdict.
    let next_task_status = decision.as_str();
    tx.execute(
        "UPDATE orchestration_tasks SET status = ?2, updated_at = ?3
         WHERE id = ?1 AND status NOT IN ('completed', 'failed')",
        params![existing.task_id, next_task_status, now],
    )?;
    audit::append_tx(
        &tx,
        "orchestration_approval_decided",
        None,
        json!({
            "approvalId": id,
            "taskId": existing.task_id,
            "decision": decision,
            "decidedBy": decided_by,
            "rejectionReason": rejection_reason
        }),
    )?;
    tx.commit()?;

    let approval = get_approval(db, &id)?;
    Ok(json!({ "approval": approval }))
}

/// Escalate a pending gate to the next role in the approval chain. The current
/// gate is archived as `escalated` and a fresh pending hand-off gate opens
/// against the same task; the escalation level and role path record who held it
/// before the hand-off. Reaching the configured maximum level is rejected.
pub fn escalate(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    expire_pending(db)?;
    let id = require_str(params, "id")?.to_string();
    let next_role_code = validate_code(require_str(params, "nextRoleCode")?)?.to_string();
    let note_raw = optional_str(params, "note").unwrap_or_default();
    let note = clamp_text(&note_raw, MAX_COMMENT_CHARS, "note")?;
    let channel = match params.get("channel").and_then(Value::as_str) {
        Some(ch) => Some(validate_enum(ch, &ALLOWED_CHANNEL, "channel")?),
        None => None,
    };
    let existing = get_approval(db, &id)?;
    if existing.status != "pending" {
        return Err(OrchestrationError::invalid(
            "only a pending approval can be escalated",
        ));
    }
    let next_level = existing.escalation_level + 1;
    if next_level > MAX_ESCALATION_LEVEL {
        return Err(OrchestrationError::invalid(
            "approval reached the maximum escalation level",
        ));
    }

    let mut path = match existing.escalation_path.as_array() {
        Some(arr) => arr.clone(),
        None => Vec::new(),
    };
    path.push(json!({
        "roleCode": existing.role_code,
        "at": existing.created_at,
        "note": note,
    }));
    let path_json = serde_json::to_string(&Value::Array(path))
        .map_err(|e| OrchestrationError::internal(e.to_string()))?;

    let now = now();
    let new_id = Uuid::new_v4().to_string();
    let next_channel = channel.unwrap_or_else(|| existing.channel.clone());

    let tx = db.conn().unchecked_transaction()?;
    tx.execute(
        "UPDATE orchestration_approvals SET
            status = 'escalated',
            decided_at = ?2,
            comment = ?3,
            updated_at = ?2
         WHERE id = ?1",
        params![id, now, note],
    )?;
    tx.execute(
        "INSERT INTO orchestration_approvals
            (id, task_id, role_code, channel, status, decided_by, decided_at, comment,
             rejection_reason, expires_at, escalation_level, escalation_path, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'pending', '', NULL, '', '', NULL, ?5, ?6, ?7, ?7)",
        params![new_id, existing.task_id, next_role_code, next_channel, next_level, path_json, now],
    )?;
    audit::append_tx(
        &tx,
        "orchestration_approval_escalated",
        None,
        json!({
            "approvalId": id,
            "escalatedApprovalId": new_id,
            "taskId": existing.task_id,
            "fromRoleCode": existing.role_code,
            "toRoleCode": next_role_code,
            "level": next_level,
            "note": note
        }),
    )?;
    tx.commit()?;

    let approval = get_approval(db, &new_id)?;
    Ok(json!({ "approval": approval, "previousApprovalId": id }))
}

/// Host-internal sweep entry invoked by the background scheduler. Mirrors the
/// lazy expiry that reads/mutations already run, so a periodic tick can close
/// out timed-out gates without waiting for the next list or decision call.
pub fn sweep(db: &Database, _params: &Value) -> Result<Value, OrchestrationError> {
    expire_pending(db)
}

/// Expire pending gates whose deadline has passed, at the first read or
/// mutation boundary that observes them. The state transition, task mirror
/// and audit record share one transaction so a timed-out gate can never stay
/// actionable after its timeout is visible. A timed-out approval mirrors its
/// task to `rejected`; terminal task states are not overridden.
pub fn expire_pending(db: &Database) -> Result<Value, OrchestrationError> {
    let now = now();
    let tx = db.conn().unchecked_transaction()?;
    let expired: Vec<(String, String, String)> = {
        let mut stmt = tx.prepare_cached(
            "SELECT id, task_id, role_code FROM orchestration_approvals
             WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?1",
        )?;
        let rows = stmt.query_map(params![now], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };
    tx.execute(
        "UPDATE orchestration_approvals SET status = 'timeout', decided_at = ?2, updated_at = ?2
         WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?1",
        params![now, now],
    )?;
    for (approval_id, task_id, role_code) in &expired {
        tx.execute(
            "UPDATE orchestration_tasks SET status = 'rejected', updated_at = ?2
             WHERE id = ?1 AND status NOT IN ('completed', 'failed')",
            params![task_id, now],
        )?;
        audit::append_tx(
            &tx,
            "orchestration_approval_timeout",
            None,
            json!({
                "approvalId": approval_id,
                "taskId": task_id,
                "roleCode": role_code
            }),
        )?;
    }
    tx.commit()?;
    Ok(json!({ "expired": expired.len() }))
}

fn get_approval(db: &Database, id: &str) -> Result<Approval, OrchestrationError> {
    let approval = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {SELECT_COLS} FROM orchestration_approvals WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_approval)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("approval not found"))?;
    Ok(approval)
}
