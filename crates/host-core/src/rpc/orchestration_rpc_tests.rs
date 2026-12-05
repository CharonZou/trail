use super::*;
use std::sync::Arc;
use tokio::sync::{mpsc, Mutex};

#[tokio::test]
async fn orchestration_routes_to_domain_handlers() {
    let dir = tempfile::tempdir().unwrap();
    let mut st = AppState::open(dir.path()).unwrap();
    st.handshook = true;
    let state = Arc::new(Mutex::new(st));
    let tx = mpsc::unbounded_channel().0;

    let created = handle_request(
        state.clone(),
        "orchestration.createRole",
        json!({ "code": "ops", "name": "Ops Agent", "department": "core" }),
        tx.clone(),
    )
    .await
    .unwrap();
    assert_eq!(created["role"]["code"], "ops");
    assert_eq!(created["role"]["status"], "active");

    let listed = handle_request(
        state.clone(),
        "orchestration.listRoles",
        json!({}),
        tx.clone(),
    )
    .await
    .unwrap();
    assert_eq!(listed["roles"].as_array().unwrap().len(), 1);

    // Unknown orchestration methods must not fall through to another domain.
    let unknown = handle_request(
        state.clone(),
        "orchestration.notARealMethod",
        json!({}),
        tx.clone(),
    )
    .await
    .unwrap_err();
    assert_eq!(unknown.data.unwrap()["errorCode"], "METHOD_NOT_FOUND");

    // Required-field validation surfaces through the RPC boundary.
    let bad = handle_request(
        state,
        "orchestration.createRole",
        json!({ "code": "x" }),
        tx,
    )
    .await
    .unwrap_err();
    assert_eq!(bad.data.unwrap()["errorCode"], "INVALID_PARAMS");
}

#[tokio::test]
async fn orchestration_department_task_approval_roundtrip_over_rpc() {
    let dir = tempfile::tempdir().unwrap();
    let mut st = AppState::open(dir.path()).unwrap();
    st.handshook = true;
    let state = Arc::new(Mutex::new(st));
    let tx = mpsc::unbounded_channel().0;

    handle_request(
        state.clone(),
        "orchestration.createDepartment",
        json!({ "name": "Core", "headCode": "lead" }),
        tx.clone(),
    )
    .await
    .unwrap();

    let task = handle_request(
        state.clone(),
        "orchestration.createTask",
        json!({ "title": "Ship release", "roleCode": "ops" }),
        tx.clone(),
    )
    .await
    .unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();

    let approval = handle_request(
        state.clone(),
        "orchestration.createApproval",
        json!({ "taskId": task_id, "roleCode": "ops", "comment": "review" }),
        tx.clone(),
    )
    .await
    .unwrap();
    let approval_id = approval["approval"]["id"].as_str().unwrap().to_string();
    assert_eq!(approval["approval"]["status"], "pending");

    let departments = handle_request(
        state.clone(),
        "orchestration.listDepartments",
        json!({}),
        tx.clone(),
    )
    .await
    .unwrap();
    assert_eq!(departments["departments"].as_array().unwrap().len(), 1);

    // Opening the approval gate escalates the task into review.
    let tasks = handle_request(
        state.clone(),
        "orchestration.listTasks",
        json!({ "status": "pending_approval" }),
        tx.clone(),
    )
    .await
    .unwrap();
    assert_eq!(tasks["tasks"].as_array().unwrap().len(), 1);
    assert_eq!(tasks["tasks"][0]["id"], task_id);

    let approvals = handle_request(
        state,
        "orchestration.listApprovals",
        json!({ "status": "pending" }),
        tx,
    )
    .await
    .unwrap();
    assert_eq!(approvals["approvals"].as_array().unwrap().len(), 1);
    assert_eq!(approvals["approvals"][0]["id"], approval_id);
}

#[tokio::test]
async fn workflow_automation_channel_routes_to_domain_handlers_over_rpc() {
    let dir = tempfile::tempdir().unwrap();
    let mut st = AppState::open(dir.path()).unwrap();
    st.handshook = true;
    let state = Arc::new(Mutex::new(st));
    let tx = mpsc::unbounded_channel().0;

    handle_request(
        state.clone(),
        "orchestration.createWorkflow",
        json!({ "name": "Release Flow", "triggerType": "manual" }),
        tx.clone(),
    )
    .await
    .unwrap();
    let workflows = handle_request(
        state.clone(),
        "orchestration.listWorkflows",
        json!({}),
        tx.clone(),
    )
    .await
    .unwrap();
    assert_eq!(workflows["workflows"].as_array().unwrap().len(), 1);

    handle_request(
        state.clone(),
        "orchestration.createAutomation",
        json!({ "name": "Reminder", "triggerExpr": "due <= now" }),
        tx.clone(),
    )
    .await
    .unwrap();
    let automations = handle_request(
        state.clone(),
        "orchestration.listAutomations",
        json!({}),
        tx.clone(),
    )
    .await
    .unwrap();
    assert_eq!(automations["automations"].as_array().unwrap().len(), 1);

    handle_request(
        state.clone(),
        "orchestration.createChannel",
        json!({ "name": "Notify", "type": "webhook" }),
        tx.clone(),
    )
    .await
    .unwrap();
    let channels = handle_request(state, "orchestration.listChannels", json!({}), tx)
        .await
        .unwrap();
    assert_eq!(channels["channels"].as_array().unwrap().len(), 1);
}
