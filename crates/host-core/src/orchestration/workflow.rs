use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    audit_event, clamp_text, now, optional_str, parse_config, require_str, ts, validate_enum,
    Database, OrchestrationError, Workflow, WorkflowRun, MAX_DESCRIPTION_CHARS, MAX_NAME_CHARS,
};

const ALLOWED_TRIGGER: [&str; 3] = ["manual", "schedule", "webhook"];
const ALLOWED_WORKFLOW_STATUS: [&str; 3] = ["active", "paused", "draft"];
const ALLOWED_RUN_STATUS: [&str; 4] = ["pending", "running", "completed", "failed"];

fn row_to_workflow(row: &rusqlite::Row<'_>) -> rusqlite::Result<Workflow> {
    Ok(Workflow {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        trigger_type: row.get(3)?,
        status: row.get(4)?,
        nodes_json: parse_config(row.get::<_, Option<String>>(5)?),
        config_json: parse_config(row.get::<_, Option<String>>(6)?),
        created_at: ts(row.get(7)?),
        updated_at: ts(row.get(8)?),
    })
}

const WORKFLOW_COLS: &str =
    "id, name, description, trigger_type, status, nodes_json, config_json, created_at, updated_at";

pub fn list(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let status = optional_str(params, "status");
    let mut sql = format!("SELECT {WORKFLOW_COLS} FROM orchestration_workflows WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if status.is_some() {
        sql.push_str(" AND status = ?");
        binds.push(status.as_deref().unwrap().to_string());
    }
    sql.push_str(" ORDER BY updated_at DESC, created_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let workflows = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_workflow)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "workflows": workflows }))
}

pub fn create(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let name = clamp_text(require_str(params, "name")?, MAX_NAME_CHARS, "name")?;
    let description_raw = optional_str(params, "description").unwrap_or_default();
    let description = clamp_text(&description_raw, MAX_DESCRIPTION_CHARS, "description")?;
    let trigger_type = validate_enum(
        params
            .get("triggerType")
            .and_then(Value::as_str)
            .unwrap_or("manual"),
        &ALLOWED_TRIGGER,
        "triggerType",
    )?;
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("active"),
        &ALLOWED_WORKFLOW_STATUS,
        "status",
    )?;
    let nodes_json = params
        .get("nodesJson")
        .cloned()
        .unwrap_or_else(|| json!([]));
    let config_json = params
        .get("configJson")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let nodes_text = serde_json::to_string(&nodes_json)
        .map_err(|e| OrchestrationError::internal(e.to_string()))?;
    let config_text = serde_json::to_string(&config_json)
        .map_err(|e| OrchestrationError::internal(e.to_string()))?;

    let id = Uuid::new_v4().to_string();
    let now = now();
    db.conn().execute(
        "INSERT INTO orchestration_workflows
                (id, name, description, trigger_type, status, nodes_json, config_json,
                 created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
        params![
            id,
            name,
            description,
            trigger_type,
            status,
            nodes_text,
            config_text,
            now
        ],
    )?;

    audit_event(
        db,
        "orchestration_workflow_created",
        json!({ "workflowId": id, "name": name, "triggerType": trigger_type, "status": status }),
    );

    let workflow = get_workflow(db, &id)?;
    Ok(json!({ "workflow": workflow }))
}

pub fn update(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    get_workflow(db, &id)?;

    let name = match optional_str(params, "name") {
        Some(value) => Some(clamp_text(&value, MAX_NAME_CHARS, "name")?),
        None => None,
    };
    let description = match optional_str(params, "description") {
        Some(value) => Some(clamp_text(&value, MAX_DESCRIPTION_CHARS, "description")?),
        None => None,
    };
    let trigger_type = match params.get("triggerType").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_TRIGGER, "triggerType")?),
        None => None,
    };
    let status = match params.get("status").and_then(Value::as_str) {
        Some(value) => Some(validate_enum(value, &ALLOWED_WORKFLOW_STATUS, "status")?),
        None => None,
    };
    let nodes_json = match params.get("nodesJson") {
        Some(value) => Some(
            serde_json::to_string(value)
                .map_err(|e| OrchestrationError::internal(e.to_string()))?,
        ),
        None => None,
    };
    let config_json = match params.get("configJson") {
        Some(value) => Some(
            serde_json::to_string(value)
                .map_err(|e| OrchestrationError::internal(e.to_string()))?,
        ),
        None => None,
    };
    let now = now();

    db.conn().execute(
        "UPDATE orchestration_workflows SET
            name = COALESCE(?2, name),
            description = COALESCE(?3, description),
            trigger_type = COALESCE(?4, trigger_type),
            status = COALESCE(?5, status),
            nodes_json = COALESCE(?6, nodes_json),
            config_json = COALESCE(?7, config_json),
            updated_at = ?8
         WHERE id = ?1",
        params![
            id,
            name,
            description,
            trigger_type,
            status,
            nodes_json,
            config_json,
            now
        ],
    )?;

    audit_event(
        db,
        "orchestration_workflow_updated",
        json!({ "workflowId": id, "status": status }),
    );

    let workflow = get_workflow(db, &id)?;
    Ok(json!({ "workflow": workflow }))
}

pub fn delete(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let id = require_str(params, "id")?.to_string();
    let affected = db.conn().execute(
        "DELETE FROM orchestration_workflows WHERE id = ?1",
        params![id],
    )?;
    if affected == 0 {
        return Err(OrchestrationError::not_found("workflow not found"));
    }
    audit_event(
        db,
        "orchestration_workflow_deleted",
        json!({ "workflowId": id }),
    );
    Ok(json!({ "ok": true, "deleted": affected }))
}

fn get_workflow(db: &Database, id: &str) -> Result<Workflow, OrchestrationError> {
    let workflow = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {WORKFLOW_COLS} FROM orchestration_workflows WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_workflow)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("workflow not found"))?;
    Ok(workflow)
}

fn row_to_run(row: &rusqlite::Row<'_>) -> rusqlite::Result<WorkflowRun> {
    let started_at: Option<i64> = row.get(4)?;
    let finished_at: Option<i64> = row.get(5)?;
    Ok(WorkflowRun {
        id: row.get(0)?,
        workflow_id: row.get(1)?,
        trigger_source: row.get(2)?,
        status: row.get(3)?,
        started_at: started_at.map(ts),
        finished_at: finished_at.map(ts),
        result_json: parse_config(row.get::<_, Option<String>>(6)?),
        error_message: row.get(7)?,
        created_at: ts(row.get(8)?),
    })
}

const RUN_COLS: &str =
    "id, workflow_id, trigger_source, status, started_at, finished_at, result_json, error_message, created_at";

pub fn list_runs(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let workflow_id = optional_str(params, "workflowId");
    let mut sql = format!("SELECT {RUN_COLS} FROM orchestration_workflow_runs WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    if let Some(workflow_id) = &workflow_id {
        sql.push_str(" AND workflow_id = ?");
        binds.push(workflow_id.clone());
    }
    sql.push_str(" ORDER BY created_at DESC");

    let mut statement = db.conn().prepare_cached(&sql)?;
    let runs = statement
        .query_map(rusqlite::params_from_iter(binds.iter()), row_to_run)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({ "runs": runs }))
}

pub fn create_run(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let workflow_id = optional_str(params, "workflowId").unwrap_or_default();
    let trigger_source = validate_enum(
        params
            .get("triggerSource")
            .and_then(Value::as_str)
            .unwrap_or("manual"),
        &ALLOWED_TRIGGER,
        "triggerSource",
    )?;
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
        "INSERT INTO orchestration_workflow_runs
                (id, workflow_id, trigger_source, status, started_at, finished_at,
                 result_json, error_message, created_at)
             VALUES (?1, ?2, ?3, ?4, NULL, NULL, ?5, ?6, ?7)",
        params![
            id,
            workflow_id,
            trigger_source,
            status,
            result_text,
            error_message,
            now
        ],
    )?;

    let run = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {RUN_COLS} FROM orchestration_workflow_runs WHERE id = ?1"
        ))?
        .query_row(params![id], row_to_run)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("workflow run not found"))?;
    Ok(json!({ "run": run }))
}

/// Trigger an active workflow: record a run and derive a proposed task that
/// flows through the existing approval gate before the B2b scheduler runs it.
///
/// `triggerSource` records how the run was admitted (`manual` / `schedule` /
/// `webhook`). Cron expression evaluation and the inbound HTTP webhook listener
/// are later iterations; this entry accepts an already-resolved trigger.
pub fn trigger(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let workflow_id = require_str(params, "workflowId")?.to_string();
    let workflow = get_workflow(db, &workflow_id)?;
    if workflow.status != "active" {
        return Err(OrchestrationError::invalid("workflow is not active"));
    }
    let trigger_source = validate_enum(
        params
            .get("triggerSource")
            .and_then(Value::as_str)
            .unwrap_or("manual"),
        &ALLOWED_TRIGGER,
        "triggerSource",
    )?;
    let payload = params.get("payload").cloned().unwrap_or_else(|| json!({}));

    let run = create_run(
        db,
        &json!({
            "workflowId": workflow_id,
            "triggerSource": trigger_source,
            "status": "running",
            "resultJson": { "source": trigger_source, "payload": payload },
        }),
    )?;

    let nodes = match workflow.nodes_json.as_array() {
        Some(items) => items.clone(),
        None => Vec::new(),
    };

    // Derive one execution task per declared node. When the workflow has no
    // graph yet, fall back to a single summary task so the trigger still
    // produces an actionable entry in the task center.
    let derived: Vec<Value> = if nodes.is_empty() {
        let task = super::tasks::create(
            db,
            &json!({
                "title": workflow.name,
                "description": workflow.description,
                "source": "workflow",
                "riskLevel": "low",
            }),
        )?;
        vec![task["task"].clone()]
    } else {
        nodes
            .iter()
            .enumerate()
            .map(|(index, node)| {
                let label = node_label(node, index);
                let prompt = node_prompt(node).unwrap_or_else(|| workflow.description.clone());
                let role_code = node
                    .get("roleCode")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                super::tasks::create(
                    db,
                    &json!({
                        "title": format!("{} · {}", workflow.name, label),
                        "description": prompt,
                        "roleCode": role_code,
                        "source": "workflow",
                        "riskLevel": "low",
                    }),
                )
                .map(|created| created["task"].clone())
            })
            .collect::<Result<Vec<_>, _>>()?
    };

    let task_ids: Vec<Value> = derived
        .iter()
        .filter_map(|task| task.get("id").cloned())
        .collect();

    // Record the derived task roster on the run so the workbench can reconcile
    // run progress against the underlying tasks.
    let run_id = run["run"]["id"].as_str().unwrap_or_default().to_string();
    let result_text = serde_json::to_string(&json!({
        "source": trigger_source,
        "payload": payload,
        "nodeCount": nodes.len(),
        "taskIds": task_ids,
    }))
    .map_err(|e| OrchestrationError::internal(e.to_string()))?;
    db.conn().execute(
        "UPDATE orchestration_workflow_runs SET result_json = ?2 WHERE id = ?1",
        params![run_id, result_text],
    )?;

    audit_event(
        db,
        "orchestration_workflow_triggered",
        json!({
            "workflowId": workflow_id,
            "triggerSource": trigger_source,
            "runId": run["run"]["id"],
            "taskIds": task_ids,
        }),
    );

    let first_task = derived.first().cloned().unwrap_or(Value::Null);
    Ok(json!({ "run": run["run"], "task": first_task, "tasks": derived }))
}

fn node_label(node: &Value, index: usize) -> String {
    if let Some(label) = node.as_str() {
        return label.trim().to_string();
    }
    if let Some(obj) = node.as_object() {
        for key in ["label", "name", "title", "type"] {
            if let Some(value) = obj.get(key).and_then(Value::as_str) {
                let trimmed = value.trim();
                if !trimmed.is_empty() {
                    return trimmed.to_string();
                }
            }
        }
    }
    format!("Step {}", index + 1)
}

/// Reconcile a workflow run to a terminal (or still-active) state after the
/// derived tasks settle. The host scheduler / session lifecycle hook calls
/// this with the aggregated outcome; the run itself does not self-execute.
pub fn finish_run(db: &Database, params: &Value) -> Result<Value, OrchestrationError> {
    let run_id = require_str(params, "runId")?.to_string();
    let status = validate_enum(
        params
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("running"),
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

    let terminal = matches!(status.as_str(), "completed" | "failed");
    let finished_at = if terminal { Some(now()) } else { None };

    let affected = db.conn().execute(
        "UPDATE orchestration_workflow_runs SET
            status = ?2,
            finished_at = ?3,
            result_json = ?4,
            error_message = ?5
         WHERE id = ?1",
        params![run_id, status, finished_at, result_text, error_message],
    )?;
    if affected == 0 {
        return Err(OrchestrationError::not_found("workflow run not found"));
    }

    audit_event(
        db,
        "orchestration_workflow_run_finished",
        json!({ "runId": run_id, "status": status }),
    );

    let run = db
        .conn()
        .prepare_cached(&format!(
            "SELECT {RUN_COLS} FROM orchestration_workflow_runs WHERE id = ?1"
        ))?
        .query_row(params![run_id], row_to_run)
        .optional()?
        .ok_or_else(|| OrchestrationError::not_found("workflow run not found"))?;
    Ok(json!({ "run": run }))
}

fn node_prompt(node: &Value) -> Option<String> {
    let obj = node.as_object()?;
    for key in ["prompt", "description", "instruction", "text"] {
        if let Some(value) = obj.get(key).and_then(Value::as_str) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}
