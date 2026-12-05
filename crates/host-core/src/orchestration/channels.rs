use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, now, optional_str, parse_config, require_str, ts, validate_enum,
    Channel, ChannelRun, Database, OrchestrationError, MAX_DESCRIPTION_CHARS, MAX_NAME_CHARS,
};
use crate::secrets::SecretStore;

const ALLOWED_TYPE: [&str; 5] = ["feishu", "dingtalk", "wechat", "webhook", "desktop"];
const ALLOWED_STATUS: [&str; 3] = ["active", "paused", "draft"];
const ALLOWED_RUN_STATUS: [&str; 4] = ["pending", "running", "completed", "failed"];
const ALLOWED_DIRECTION: [&str; 2] = ["inbound", "outbound"];

const MAX_REF_CHARS: usize = 120;

/// SecretStore reference key for a channel's credential. The plaintext secret
/// never reaches the channel table; only this reference is persisted.
fn secret_ref(channel_id: &str) -> String {
    format!("secret:channel:{channel_id}:secret")
}

fn row_to_channel(row: &rusqlite::Row<'_>) -> rusqlite::Result<Channel> {
    Ok(Channel {
        id: row.get(0)?,
        channel_type: row.get(1)?,
        name: row.get(2)?,
        app_id: row.get(3)?,
        credential_ref: row.get(4)?,
        default_chat_id: row.get(5)?,
        role_roster_json: parse_config(row.get::<_, Option<String>>(6)?),
        status: row.get(7)?,
        enabled: row.get::<_, i64>(8)? != 0,
        config_json: parse_config(row.get::<_, Option<String>>(9)?),
        created_at: ts(row.get(10)?),
        updated_at: ts(row.get(11)?),
    })
}

const CHANNEL_COLS: &str = "id, type, name, app_id, credential_ref, default_chat_id, \
    role_roster_json, status, enabled, config_json, created_at, updated_at";

pub fn list(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let status = optional_str(params, "status");
    let channel_type = optional_str(params, "type");
    let mut sql = format!("SELECT {CHANNEL_COLS} FROM orchestration_channels WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if status.is_some() {
        sql.push_str(" AND status = ?");
        binds.push(status.as_deref().unwrap().to_string());
    }
    if let Some(channel_type) = &channel_type {
        sql.push_str(" AND type = ?");
        binds.push(channel_type.clone());
    }
    sql.push_str(" ORDER BY updated_at DESC, created_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let channels = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_channel)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "channels": channels }))
}

fn roster_value(params: &Value) -> Value {
    params
        .get("roleRoster")
        .cloned()
        .unwrap_or_else(|| json!([]))
}

fn config_value(params: &Value) -> Value {
    params
        .get("configJson")
        .cloned()
        .unwrap_or_else(|| json!({}))
}

pub fn create(
    db: &Database,
    secrets: &SecretStore,
    params: &Value,
) -> Result<Value, OrchestrationError> {
    let channel_type = validate_enum(
        params
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("webhook"),
        &ALLOWED_TYPE,
        "type",
    )?;
    let name = clamp_text(require_str(params, "name")?, MAX_NAME_CHARS, "name")?;
    let app_id_raw = optional_str(params, "appId").unwrap_or_default();
    let app_id = clamp_text(&app_id_raw, MAX_REF_CHARS, "appId")?;
    let default_chat_id_raw = optional_str(params, "defaultChatId").unwrap_or_default();
    let default_chat_id = clamp_text(&default_chat_id_raw, MAX_REF_CHARS, "defaultChatId")?;
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("active"),
        &ALLOWED_STATUS,
        "status",
    )?;
    let enabled = params
        .get("enabled")
        .and_then(Value::as_bool)
        .unwrap_or(true);

    let roster_text = serde_json::to_string(&roster_value(params))
        .map_err(|e| OrchestrationError::internal(e.to_string()))?;
    let config_text = serde_json::to_string(&config_value(params))
        .map_err(|e| OrchestrationError::internal(e.to_string()))?;

    let id = Uuid::new_v4().to_string();
    // A plaintext secret (token / appSecret) supplied once is encrypted into
    // the host SecretStore; the channel row persists only the reference key.
    // No secret value is written to the table or the audit payload.
    let credential_ref = match params.get("secret").and_then(Value::as_str) {
        Some(secret) if !secret.trim().is_empty() => {
            let r = secret_ref(&id);
            secrets.set(&r, secret)?;
            r
        }
        _ => {
            let raw = optional_str(params, "credentialRef").unwrap_or_default();
            clamp_text(&raw, MAX_REF_CHARS, "credentialRef")?
        }
    };
    let now = now();
    db.conn().execute(
        "INSERT INTO orchestration_channels
                (id, type, name, app_id, credential_ref, default_chat_id,
                 role_roster_json, status, enabled, config_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
        params![
            id,
            channel_type,
            name,
            app_id,
            credential_ref,
            default_chat_id,
            roster_text,
            status,
            enabled as i64,
            config_text,
            now
        ],
    )?;

    audit_event(
        db,
        "orchestration_channel_created",
        json!({ "channelId": id, "name": name, "type": channel_type, "status": status }),
    );

    let channel = get_channel(db, &id)?;
    Ok(json!({ "channel": channel }))
}

pub fn update(
    db: &Database,
    secrets: &SecretStore,
    params: &Value,
) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    get_channel(db, &id)?;

    let name = match optional_str(params, "name") {
        Some(value) => Some(clamp_text(&value, MAX_NAME_CHARS, "name")?),
        None => None,
    };
    let channel_type = match params.get("type").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_TYPE, "type")?),
        None => None,
    };
    let app_id = match optional_str(params, "appId") {
        Some(value) => Some(clamp_text(&value, MAX_REF_CHARS, "appId")?),
        None => None,
    };
    // A plaintext secret rotates the stored credential under the channel's
    // stable ref. A bare `credentialRef` rewrites the reference; otherwise the
    // existing reference is kept.
    let credential_ref = match params.get("secret").and_then(Value::as_str) {
        Some(secret) if !secret.trim().is_empty() => {
            let r = secret_ref(&id);
            secrets.set(&r, secret)?;
            Some(r)
        }
        _ => match optional_str(params, "credentialRef") {
            Some(value) => Some(clamp_text(&value, MAX_REF_CHARS, "credentialRef")?),
            None => None,
        },
    };
    let default_chat_id = match optional_str(params, "defaultChatId") {
        Some(value) => Some(clamp_text(&value, MAX_REF_CHARS, "defaultChatId")?),
        None => None,
    };
    let status = match params.get("status").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_STATUS, "status")?),
        None => None,
    };
    let enabled = params.get("enabled").and_then(Value::as_bool);
    let roster_text = match params.get("roleRoster") {
        Some(value) => Some(
            serde_json::to_string(value)
                .map_err(|e| OrchestrationError::internal(e.to_string()))?,
        ),
        None => None,
    };
    let config_text = match params.get("configJson") {
        Some(value) => Some(
            serde_json::to_string(value)
                .map_err(|e| OrchestrationError::internal(e.to_string()))?,
        ),
        None => None,
    };
    let now = now();

    db.conn().execute(
        "UPDATE orchestration_channels SET
            type = COALESCE(?2, type),
            name = COALESCE(?3, name),
            app_id = COALESCE(?4, app_id),
            credential_ref = COALESCE(?5, credential_ref),
            default_chat_id = COALESCE(?6, default_chat_id),
            role_roster_json = COALESCE(?7, role_roster_json),
            status = COALESCE(?8, status),
            enabled = COALESCE(?9, enabled),
            config_json = COALESCE(?10, config_json),
            updated_at = ?11
         WHERE id = ?1",
        params![
            id,
            channel_type,
            name,
            app_id,
            credential_ref,
            default_chat_id,
            roster_text,
            status,
            enabled.map(|v| v as i64),
            config_text,
            now
        ],
    )?;

    audit_event(
        db,
        "orchestration_channel_updated",
        json!({ "channelId": id, "status": status }),
    );

    let channel = get_channel(db, &id)?;
    Ok(json!({ "channel": channel }))
}

pub fn delete(
    db: &Database,
    secrets: &SecretStore,
    params: &Value,
) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    let existing = get_channel(db, &id)?;
    let affected = db.conn().execute(
        "DELETE FROM orchestration_channels WHERE id = ?1",
        params![id],
    )?;
    if affected == 0 {
        return Err(OrchestrationError::not_found("channel not found"));
    }
    // Release the stored credential once the channel row is gone. A secret
    // cleanup failure must not resurrect the channel row; it is best-effort.
    if !existing.credential_ref.is_empty() {
        let _ = secrets.delete(&existing.credential_ref);
    }
    audit_event(
        db,
        "orchestration_channel_deleted",
        json!({ "channelId": id }),
    );
    Ok(json!({ "ok": true, "deleted": affected }))
}

/// Host-internal read of a channel's stored plaintext credential. This channel
/// is never opened to plugin views through the bridge; only the outbound message
/// path uses it, and list/detail responses never echo the secret.
pub fn get_secret(
    db: &Database,
    secrets: &SecretStore,
    params: &Value,
) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "channelId")?.to_string();
    let channel = get_channel(db, &id)?;
    let secret = if channel.credential_ref.is_empty() {
        None
    } else {
        secrets.get(&channel.credential_ref)?
    };
    Ok(json!({ "channelId": id, "secret": secret }))
}

fn get_channel(db: &Database, id: &str) -> Result<Channel, OrchestrationError> {
    let channel = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {CHANNEL_COLS} FROM orchestration_channels WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_channel)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("channel not found"))?;
    Ok(channel)
}

fn row_to_run(row: &rusqlite::Row<'_>) -> rusqlite::Result<ChannelRun> {
    let started_at: Option<i64> = row.get(6)?;
    let finished_at: Option<i64> = row.get(7)?;
    Ok(ChannelRun {
        id: row.get(0)?,
        channel_id: row.get(1)?,
        direction: row.get(2)?,
        role_code: row.get(3)?,
        session_id: row.get(4)?,
        status: row.get(5)?,
        started_at: started_at.map(ts),
        finished_at: finished_at.map(ts),
        result_json: parse_config(row.get::<_, Option<String>>(8)?),
        error_message: row.get(9)?,
        created_at: ts(row.get(10)?),
    })
}

const RUN_COLS: &str = "id, channel_id, direction, role_code, session_id, status, \
    started_at, finished_at, result_json, error_message, created_at";

pub fn list_runs(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let channel_id = optional_str(params, "channelId");
    let mut sql = format!("SELECT {RUN_COLS} FROM orchestration_channel_runs WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if let Some(channel_id) = &channel_id {
        sql.push_str(" AND channel_id = ?");
        binds.push(channel_id.clone());
    }
    sql.push_str(" ORDER BY created_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let runs = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_run)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "runs": runs }))
}

pub fn create_run(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let channel_id = optional_str(params, "channelId").unwrap_or_default();
    let direction = validate_enum(
        params
            .get("direction")
            .and_then(Value::as_str)
            .unwrap_or("outbound"),
        &ALLOWED_DIRECTION,
        "direction",
    )?;
    let role_code = optional_str(params, "roleCode").unwrap_or_default();
    let session_id = optional_str(params, "sessionId").unwrap_or_default();
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("pending"),
        &ALLOWED_RUN_STATUS,
        "status",
    )?;
    let result_json = params
        .get("resultJson")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let result_text = serde_json::to_string(&result_json)
        .map_err(|e| OrchestrationError::internal(e.to_string()))?;
    let error_raw = optional_str(params, "errorMessage").unwrap_or_default();
    let error_message = clamp_text(&error_raw, MAX_DESCRIPTION_CHARS, "errorMessage")?;

    let id = Uuid::new_v4().to_string();
    let now = now();
    db.conn().execute(
        "INSERT INTO orchestration_channel_runs
                (id, channel_id, direction, role_code, session_id, status,
                 started_at, finished_at, result_json, error_message, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL, ?7, ?8, ?9)",
        params![
            id,
            channel_id,
            direction,
            role_code,
            session_id,
            status,
            result_text,
            error_message,
            now
        ],
    )?;

    let run = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {RUN_COLS} FROM orchestration_channel_runs WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_run)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("channel run not found"))?;
    Ok(json!({ "run": run }))
}
