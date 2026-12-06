use super::*;
use crate::secrets::SecretStore;
use serde_json::json;

fn open_db() -> (tempfile::TempDir, Database) {
    let dir = tempfile::tempdir().expect("temp dir");
    let db = Database::open(&dir.path().join("test.sqlite")).expect("open db");
    (dir, db)
}

#[test]
fn role_create_list_update_delete_roundtrip() {
    let (_dir, db) = open_db();

    let created = roles::create(
        &db,
        &json!({
            "code": "ops",
            "name": "Ops Agent",
            "department": "core",
            "autonomyLevel": "approval_for_risky",
            "configJson": { "mode": "watch" }
        }),
    )
    .unwrap();
    assert_eq!(created["role"]["code"], "ops");
    assert_eq!(created["role"]["status"], "active");
    assert_eq!(created["role"]["configJson"]["mode"], "watch");

    let listed = roles::list(&db, &json!({ "department": "core" })).unwrap();
    assert_eq!(listed["roles"].as_array().unwrap().len(), 1);
    assert_eq!(listed["roles"][0]["autonomyLevel"], "approval_for_risky");

    let duplicate = roles::create(&db, &json!({ "code": "ops", "name": "x" })).unwrap_err();
    assert_eq!(duplicate.kind, "INVALID_PARAMS");

    roles::update(
        &db,
        &json!({ "code": "ops", "name": "Ops Lead", "status": "paused" }),
    )
    .unwrap();
    let after = roles::list(&db, &json!({})).unwrap();
    assert_eq!(after["roles"][0]["name"], "Ops Lead");
    assert_eq!(after["roles"][0]["status"], "paused");

    roles::delete(&db, &json!({ "code": "ops" })).unwrap();
    let empty = roles::list(&db, &json!({})).unwrap();
    assert_eq!(empty["roles"].as_array().unwrap().len(), 0);
}

#[test]
fn role_rejects_invalid_status() {
    let (_dir, db) = open_db();
    let error = roles::create(
        &db,
        &json!({ "code": "r1", "name": "R1", "status": "bogus" }),
    )
    .unwrap_err();
    assert_eq!(error.kind, "INVALID_PARAMS");
}

#[test]
fn department_create_unique_and_update() {
    let (_dir, db) = open_db();

    let created = departments::create(
        &db,
        &json!({ "name": "Core", "sortOrder": 1, "headCode": "lead" }),
    )
    .unwrap();
    let id = created["department"]["id"].as_str().unwrap().to_string();
    assert_eq!(created["department"]["headCode"], "lead");

    let duplicate = departments::create(&db, &json!({ "name": "Core" })).unwrap_err();
    assert_eq!(duplicate.kind, "INVALID_PARAMS");

    departments::update(&db, &json!({ "id": id, "headCode": "ops", "sortOrder": 3 })).unwrap();
    let listed = departments::list(&db).unwrap();
    assert_eq!(listed["departments"][0]["headCode"], "ops");
    assert_eq!(listed["departments"][0]["sortOrder"], 3);

    let missing = departments::delete(&db, &json!({ "id": "nope" })).unwrap_err();
    assert_eq!(missing.kind, "NOT_FOUND");
}

#[test]
fn task_defaults_filter_and_update() {
    let (_dir, db) = open_db();

    let first = tasks::create(&db, &json!({ "title": "T1", "roleCode": "ops" })).unwrap();
    assert_eq!(first["task"]["source"], "console");
    assert_eq!(first["task"]["status"], "proposed");
    assert_eq!(first["task"]["riskLevel"], "low");

    tasks::create(&db, &json!({ "title": "T2", "status": "completed" })).unwrap();

    let done = tasks::list(&db, &json!({ "status": "completed" })).unwrap();
    assert_eq!(done["tasks"].as_array().unwrap().len(), 1);
    assert_eq!(done["tasks"][0]["title"], "T2");

    let first_id = first["task"]["id"].as_str().unwrap().to_string();
    tasks::update(
        &db,
        &json!({ "id": first_id, "status": "pending_approval", "riskLevel": "high" }),
    )
    .unwrap();
    let updated = tasks::list(&db, &json!({ "roleCode": "ops" })).unwrap();
    assert_eq!(updated["tasks"][0]["status"], "pending_approval");
    assert_eq!(updated["tasks"][0]["riskLevel"], "high");

    let bad =
        tasks::create(&db, &json!({ "title": "T3", "riskLevel": "critical-plus" })).unwrap_err();
    assert_eq!(bad.kind, "INVALID_PARAMS");
}

#[test]
fn task_status_follows_lifecycle_and_rejects_illegal_jumps() {
    let (_dir, db) = open_db();

    let created = tasks::create(&db, &json!({ "title": "Lifecycle", "roleCode": "ops" })).unwrap();
    let id = created["task"]["id"].as_str().unwrap().to_string();

    // Legal happy path through the approval gate and execution.
    for next in ["pending_approval", "approved", "executing", "completed"] {
        tasks::update(&db, &json!({ "id": id, "status": next })).unwrap();
    }
    let done = tasks::list(&db, &json!({ "roleCode": "ops" })).unwrap();
    assert_eq!(done["tasks"][0]["status"], "completed");

    // Terminal state cannot be rolled back.
    let rollback = tasks::update(&db, &json!({ "id": id, "status": "proposed" })).unwrap_err();
    assert_eq!(rollback.kind, "INVALID_PARAMS");

    // A fresh task cannot skip the gate straight to execution.
    let skipped = tasks::create(&db, &json!({ "title": "Skip" })).unwrap();
    let skip_id = skipped["task"]["id"].as_str().unwrap().to_string();
    let illegal = tasks::update(&db, &json!({ "id": skip_id, "status": "executing" })).unwrap_err();
    assert_eq!(illegal.kind, "INVALID_PARAMS");

    // Non-status edits still apply without touching the state machine.
    tasks::update(&db, &json!({ "id": skip_id, "title": "Skip Revised" })).unwrap();
    let revised = tasks::list(&db, &json!({})).unwrap();
    assert_eq!(revised["tasks"][0]["title"], "Skip Revised");
}

#[test]
fn approval_create_decide_once_and_filter() {
    let (_dir, db) = open_db();

    let task = tasks::create(&db, &json!({ "title": "Ship", "roleCode": "ops" })).unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();

    let created = approvals::create(
        &db,
        &json!({ "taskId": task_id, "roleCode": "ops", "comment": "needs review" }),
    )
    .unwrap();
    assert_eq!(created["approval"]["status"], "pending");
    let id = created["approval"]["id"].as_str().unwrap().to_string();

    approvals::decide(
        &db,
        &json!({ "id": id, "decision": "approved", "decidedBy": "boss", "comment": "ok" }),
    )
    .unwrap();

    let decided = approvals::list(&db, &json!({})).unwrap();
    let row = &decided["approvals"][0];
    assert_eq!(row["status"], "approved");
    assert_eq!(row["decidedBy"], "boss");
    assert!(row["decidedAt"].is_string());

    // A decided approval cannot be re-decided.
    let again = approvals::decide(&db, &json!({ "id": id, "decision": "rejected" })).unwrap_err();
    assert_eq!(again.kind, "INVALID_PARAMS");

    let pending = approvals::list(&db, &json!({ "status": "pending" })).unwrap();
    assert_eq!(pending["approvals"].as_array().unwrap().len(), 0);
}

#[test]
fn approval_gate_mirrors_decision_onto_task() {
    let (_dir, db) = open_db();

    let task = tasks::create(&db, &json!({ "title": "Review", "roleCode": "ops" })).unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();

    // Opening an approval gate moves the task into review.
    let created = approvals::create(&db, &json!({ "taskId": task_id, "roleCode": "ops" })).unwrap();
    let approval_id = created["approval"]["id"].as_str().unwrap().to_string();

    let listed = tasks::list(&db, &json!({})).unwrap();
    assert_eq!(listed["tasks"][0]["status"], "pending_approval");

    // Approving resolves the task to approved.
    approvals::decide(&db, &json!({ "id": approval_id, "decision": "approved" })).unwrap();
    let after_approve = tasks::list(&db, &json!({})).unwrap();
    assert_eq!(after_approve["tasks"][0]["status"], "approved");

    // A second approval gate on a rejected path mirrors rejection.
    let task2 = tasks::create(&db, &json!({ "title": "Reject me" })).unwrap();
    let task2_id = task2["task"]["id"].as_str().unwrap().to_string();
    let gate2 = approvals::create(&db, &json!({ "taskId": task2_id, "roleCode": "ops" })).unwrap();
    let gate2_id = gate2["approval"]["id"].as_str().unwrap().to_string();
    approvals::decide(
        &db,
        &json!({ "id": gate2_id, "decision": "rejected", "rejectionReason": "risk" }),
    )
    .unwrap();
    let after_reject = tasks::list(&db, &json!({ "title": "Reject me" })).unwrap();
    assert_eq!(after_reject["tasks"][0]["status"], "rejected");
}

#[test]
fn approval_create_reports_missing_task() {
    let (_dir, db) = open_db();
    let missing =
        approvals::create(&db, &json!({ "taskId": "ghost-task", "roleCode": "ops" })).unwrap_err();
    assert_eq!(missing.kind, "NOT_FOUND");
}

#[test]
fn role_rejects_missing_required_and_malformed_code() {
    let (_dir, db) = open_db();

    // Missing required name.
    let missing_name = roles::create(&db, &json!({ "code": "ops" })).unwrap_err();
    assert_eq!(missing_name.kind, "INVALID_PARAMS");

    // Code must start with a letter/digit and allow only alphanumerics, '.', '_', '-'.
    for bad_code in ["ab cd", "ab!", ".lead", "-lead"] {
        let bad = roles::create(&db, &json!({ "code": bad_code, "name": "R" })).unwrap_err();
        assert_eq!(
            bad.kind, "INVALID_PARAMS",
            "code {bad_code} should be rejected"
        );
    }
}

#[test]
fn role_rejects_overlong_name() {
    let (_dir, db) = open_db();
    let too_long = "x".repeat(MAX_NAME_CHARS + 1);
    let error = roles::create(&db, &json!({ "code": "long", "name": too_long })).unwrap_err();
    assert_eq!(error.kind, "INVALID_PARAMS");
}

#[test]
fn missing_role_or_task_delete_reports_not_found() {
    let (_dir, db) = open_db();

    let missing_role = roles::delete(&db, &json!({ "code": "ghost" })).unwrap_err();
    assert_eq!(missing_role.kind, "NOT_FOUND");

    let missing_task = tasks::delete(&db, &json!({ "id": "ghost" })).unwrap_err();
    assert_eq!(missing_task.kind, "NOT_FOUND");
}

#[test]
fn update_missing_entity_reports_not_found() {
    let (dir, db) = open_db();
    let secrets = SecretStore::open(&dir.path()).unwrap();

    let missing_role = roles::update(&db, &json!({ "code": "ghost", "name": "x" })).unwrap_err();
    assert_eq!(missing_role.kind, "NOT_FOUND");

    let missing_department =
        departments::update(&db, &json!({ "id": "ghost", "name": "x" })).unwrap_err();
    assert_eq!(missing_department.kind, "NOT_FOUND");

    let missing_task = tasks::update(&db, &json!({ "id": "ghost", "title": "x" })).unwrap_err();
    assert_eq!(missing_task.kind, "NOT_FOUND");

    let missing_workflow =
        workflow::update(&db, &json!({ "id": "ghost", "name": "x" })).unwrap_err();
    assert_eq!(missing_workflow.kind, "NOT_FOUND");

    let missing_automation =
        automation::update(&db, &json!({ "id": "ghost", "name": "x" })).unwrap_err();
    assert_eq!(missing_automation.kind, "NOT_FOUND");

    let missing_channel =
        channels::update(&db, &secrets, &json!({ "id": "ghost", "name": "x" })).unwrap_err();
    assert_eq!(missing_channel.kind, "NOT_FOUND");
}

#[test]
fn approval_requires_task_and_role() {
    let (_dir, db) = open_db();

    let missing_task = approvals::create(&db, &json!({ "roleCode": "ops" })).unwrap_err();
    assert_eq!(missing_task.kind, "INVALID_PARAMS");

    let missing_role = approvals::create(&db, &json!({ "taskId": "t1" })).unwrap_err();
    assert_eq!(missing_role.kind, "INVALID_PARAMS");
}

#[test]
fn workflow_create_list_update_delete_roundtrip() {
    let (_dir, db) = open_db();

    let created = workflow::create(
        &db,
        &json!({ "name": "Qa Flow", "description": "smoke test", "triggerType": "manual" }),
    )
    .unwrap();
    assert_eq!(created["workflow"]["name"], "Qa Flow");
    assert_eq!(created["workflow"]["triggerType"], "manual");
    assert_eq!(created["workflow"]["status"], "active");

    let listed = workflow::list(&db, &json!({})).unwrap();
    assert_eq!(listed["workflows"].as_array().unwrap().len(), 1);

    let id = created["workflow"]["id"].as_str().unwrap().to_string();
    workflow::update(
        &db,
        &json!({ "id": id, "status": "paused", "configJson": { "retries": 2 } }),
    )
    .unwrap();
    let updated = workflow::list(&db, &json!({ "status": "paused" })).unwrap();
    assert_eq!(updated["workflows"][0]["configJson"]["retries"], 2);

    workflow::delete(&db, &json!({ "id": id })).unwrap();
    let empty = workflow::list(&db, &json!({})).unwrap();
    assert_eq!(empty["workflows"].as_array().unwrap().len(), 0);
}

#[test]
fn workflow_runs_record_status_and_filter_by_workflow() {
    let (_dir, db) = open_db();

    let workflow = workflow::create(
        &db,
        &json!({ "name": "Release Flow", "triggerType": "schedule" }),
    )
    .unwrap();
    let workflow_id = workflow["workflow"]["id"].as_str().unwrap().to_string();

    let run = workflow::create_run(
        &db,
        &json!({ "workflowId": workflow_id, "triggerSource": "schedule" }),
    )
    .unwrap();
    assert_eq!(run["run"]["status"], "pending");
    assert!(run["run"]["createdAt"].is_string());

    let runs = workflow::list_runs(&db, &json!({ "workflowId": workflow_id })).unwrap();
    assert_eq!(runs["runs"].as_array().unwrap().len(), 1);
    assert_eq!(runs["runs"][0]["workflowId"], workflow_id);

    let other = workflow::list_runs(&db, &json!({ "workflowId": "missing" })).unwrap();
    assert_eq!(other["runs"].as_array().unwrap().len(), 0);
}

#[test]
fn workflow_rejects_invalid_trigger() {
    let (_dir, db) = open_db();
    let error =
        workflow::create(&db, &json!({ "name": "Bad", "triggerType": "teleport" })).unwrap_err();
    assert_eq!(error.kind, "INVALID_PARAMS");
}

#[test]
fn automation_create_list_update_delete_roundtrip() {
    let (_dir, db) = open_db();

    let created = automation::create(
        &db,
        &json!({ "name": "Daily Digest", "triggerExpr": "0 9 * * *", "enabled": true }),
    )
    .unwrap();
    assert_eq!(created["automation"]["name"], "Daily Digest");
    assert_eq!(created["automation"]["enabled"], true);

    let listed = automation::list(&db, &json!({})).unwrap();
    assert_eq!(listed["automations"].as_array().unwrap().len(), 1);

    let id = created["automation"]["id"].as_str().unwrap().to_string();
    automation::update(
        &db,
        &json!({ "id": id, "status": "paused", "actionJson": { "channel": "feishu" } }),
    )
    .unwrap();
    let updated = automation::list(&db, &json!({ "status": "paused" })).unwrap();
    assert_eq!(updated["automations"][0]["actionJson"]["channel"], "feishu");

    automation::delete(&db, &json!({ "id": id })).unwrap();
    let empty = automation::list(&db, &json!({})).unwrap();
    assert_eq!(empty["automations"].as_array().unwrap().len(), 0);
}

#[test]
fn automation_runs_record_status_and_filter_by_automation() {
    let (_dir, db) = open_db();

    let automation = automation::create(
        &db,
        &json!({ "name": "Onboarding", "triggerExpr": "event:new_member" }),
    )
    .unwrap();
    let automation_id = automation["automation"]["id"].as_str().unwrap().to_string();

    let run = automation::create_run(&db, &json!({ "automationId": automation_id })).unwrap();
    assert_eq!(run["run"]["status"], "pending");

    let runs = automation::list_runs(&db, &json!({ "automationId": automation_id })).unwrap();
    assert_eq!(runs["runs"].as_array().unwrap().len(), 1);
    assert_eq!(runs["runs"][0]["automationId"], automation_id);

    let other = automation::list_runs(&db, &json!({ "automationId": "missing" })).unwrap();
    assert_eq!(other["runs"].as_array().unwrap().len(), 0);
}

#[test]
fn channel_create_list_update_delete_roundtrip() {
    let (dir, db) = open_db();
    let secrets = SecretStore::open(&dir.path()).unwrap();

    let created = channels::create(
        &db,
        &secrets,
        &json!({
            "name": "Feishu Main",
            "type": "feishu",
            "appId": "cli_abc",
            "credentialRef": "secret:feishu-main",
            "defaultChatId": "oc_123",
            "roleRoster": [{ "roleCode": "ops", "chatId": "oc_ops" }],
            "enabled": true
        }),
    )
    .unwrap();
    assert_eq!(created["channel"]["name"], "Feishu Main");
    assert_eq!(created["channel"]["type"], "feishu");
    assert_eq!(created["channel"]["appId"], "cli_abc");
    assert_eq!(created["channel"]["credentialRef"], "secret:feishu-main");
    assert_eq!(created["channel"]["roleRosterJson"][0]["roleCode"], "ops");
    assert_eq!(created["channel"]["enabled"], true);

    let listed = channels::list(&db, &json!({ "type": "feishu" })).unwrap();
    assert_eq!(listed["channels"].as_array().unwrap().len(), 1);

    let id = created["channel"]["id"].as_str().unwrap().to_string();
    channels::update(
        &db,
        &secrets,
        &json!({ "id": id, "status": "paused", "defaultChatId": "oc_456" }),
    )
    .unwrap();
    let updated = channels::list(&db, &json!({ "status": "paused" })).unwrap();
    assert_eq!(updated["channels"][0]["defaultChatId"], "oc_456");

    channels::delete(&db, &secrets, &json!({ "id": id })).unwrap();
    let empty = channels::list(&db, &json!({})).unwrap();
    assert_eq!(empty["channels"].as_array().unwrap().len(), 0);
}

#[test]
fn channel_runs_record_direction_and_filter_by_channel() {
    let (dir, db) = open_db();
    let secrets = SecretStore::open(&dir.path()).unwrap();

    let channel = channels::create(
        &db,
        &secrets,
        &json!({ "name": "Webhook", "type": "webhook" }),
    )
    .unwrap();
    let channel_id = channel["channel"]["id"].as_str().unwrap().to_string();

    let run = channels::create_run(
        &db,
        &json!({ "channelId": channel_id, "direction": "outbound", "roleCode": "ops" }),
    )
    .unwrap();
    assert_eq!(run["run"]["status"], "pending");
    assert_eq!(run["run"]["direction"], "outbound");
    assert_eq!(run["run"]["roleCode"], "ops");

    let runs = channels::list_runs(&db, &json!({ "channelId": channel_id })).unwrap();
    assert_eq!(runs["runs"].as_array().unwrap().len(), 1);
    assert_eq!(runs["runs"][0]["channelId"], channel_id);

    let other = channels::list_runs(&db, &json!({ "channelId": "missing" })).unwrap();
    assert_eq!(other["runs"].as_array().unwrap().len(), 0);
}

#[test]
fn channel_rejects_invalid_type() {
    let (dir, db) = open_db();
    let secrets = SecretStore::open(&dir.path()).unwrap();
    let error =
        channels::create(&db, &secrets, &json!({ "name": "Bad", "type": "telegram" })).unwrap_err();
    assert_eq!(error.kind, "INVALID_PARAMS");
}

#[test]
fn approval_create_and_decide_write_host_audit_entries() {
    let (_dir, db) = open_db();

    let task = tasks::create(&db, &json!({ "title": "Audit", "roleCode": "ops" })).unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();
    let gate = approvals::create(&db, &json!({ "taskId": task_id, "roleCode": "ops" })).unwrap();
    let gate_id = gate["approval"]["id"].as_str().unwrap().to_string();

    let created: i64 = db
        .conn()
        .query_row(
            "SELECT COUNT(*) FROM audit_log WHERE kind = 'orchestration_approval_created'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(created, 1);

    approvals::decide(&db, &json!({ "id": gate_id, "decision": "approved" })).unwrap();
    let decided: i64 = db
        .conn()
        .query_row(
            "SELECT COUNT(*) FROM audit_log WHERE kind = 'orchestration_approval_decided'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(decided, 1);
}

#[test]
fn approval_expires_after_deadline_and_blocks_redecide() {
    let (_dir, db) = open_db();

    let task = tasks::create(&db, &json!({ "title": "Time out", "roleCode": "ops" })).unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();
    let gate = approvals::create(&db, &json!({ "taskId": task_id, "roleCode": "ops" })).unwrap();
    let gate_id = gate["approval"]["id"].as_str().unwrap().to_string();

    // Backdate the deadline so the next boundary scan treats it as expired.
    db.conn()
        .execute(
            "UPDATE orchestration_approvals SET expires_at = ?1 WHERE id = ?2",
            rusqlite::params![crate::db::now_ms() - 1000, gate_id],
        )
        .unwrap();

    approvals::list(&db, &json!({})).unwrap();

    let listed = approvals::list(&db, &json!({})).unwrap();
    let row = &listed["approvals"][0];
    assert_eq!(row["status"], "timeout");
    assert!(row["expiresAt"].is_string());

    let tasks = tasks::list(&db, &json!({ "title": "Time out" })).unwrap();
    assert_eq!(tasks["tasks"][0]["status"], "rejected");

    let timed_out: i64 = db
        .conn()
        .query_row(
            "SELECT COUNT(*) FROM audit_log WHERE kind = 'orchestration_approval_timeout'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(timed_out, 1);

    // A timed-out gate cannot be decided anymore.
    let again =
        approvals::decide(&db, &json!({ "id": gate_id, "decision": "approved" })).unwrap_err();
    assert_eq!(again.kind, "INVALID_PARAMS");
}

#[test]
fn approval_future_deadline_stays_pending_and_past_deadline_is_rejected() {
    let (_dir, db) = open_db();

    let task = tasks::create(&db, &json!({ "title": "Not yet", "roleCode": "ops" })).unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();
    let future = crate::db::now_ms() + 3_600_000;
    approvals::create(
        &db,
        &json!({ "taskId": task_id, "roleCode": "ops", "expiresAt": future }),
    )
    .unwrap();
    let pending = approvals::list(&db, &json!({ "status": "pending" })).unwrap();
    assert_eq!(pending["approvals"].as_array().unwrap().len(), 1);

    let past = crate::db::now_ms() - 1000;
    let bad = approvals::create(
        &db,
        &json!({ "taskId": task_id, "roleCode": "ops", "expiresAt": past }),
    )
    .unwrap_err();
    assert_eq!(bad.kind, "INVALID_PARAMS");
}

#[test]
fn workflow_and_channel_writes_write_host_audit_entries() {
    let (dir, db) = open_db();
    let secrets = SecretStore::open(&dir.path()).unwrap();

    workflow::create(
        &db,
        &json!({ "name": "Audit Flow", "triggerType": "manual" }),
    )
    .unwrap();
    channels::create(
        &db,
        &secrets,
        &json!({ "name": "Audit Channel", "type": "webhook" }),
    )
    .unwrap();

    let workflow_created: i64 = db
        .conn()
        .query_row(
            "SELECT COUNT(*) FROM audit_log WHERE kind = 'orchestration_workflow_created'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(workflow_created, 1);

    let channel_created: i64 = db
        .conn()
        .query_row(
            "SELECT COUNT(*) FROM audit_log WHERE kind = 'orchestration_channel_created'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(channel_created, 1);
}

#[test]
fn session_for_task_resolves_bound_session_or_null() {
    let (_dir, db) = open_db();

    db.conn()
        .execute(
            "INSERT INTO orchestration_session_links
                (session_id, role_code, kind, task_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            rusqlite::params!["sess-1", "ops", "task", "task-1", crate::db::now_ms()],
        )
        .unwrap();

    let bound = links::session_for_task(&db, &json!({ "taskId": "task-1" })).unwrap();
    assert_eq!(bound["sessionId"], "sess-1");

    let missing = links::session_for_task(&db, &json!({ "taskId": "task-9" })).unwrap();
    assert!(missing["sessionId"].is_null());

    let reversed = links::task_for_session(&db, &json!({ "sessionId": "sess-1" })).unwrap();
    assert_eq!(reversed["taskId"], "task-1");

    let reversed_missing = links::task_for_session(&db, &json!({ "sessionId": "sess-9" })).unwrap();
    assert!(reversed_missing["taskId"].is_null());

    let bad = links::session_for_task(&db, &json!({})).unwrap_err();
    assert_eq!(bad.kind, "INVALID_PARAMS");

    let bad_session = links::task_for_session(&db, &json!({})).unwrap_err();
    assert_eq!(bad_session.kind, "INVALID_PARAMS");
}

#[test]
fn bind_task_session_resolves_and_rebinds() {
    let (_dir, db) = open_db();

    let task = tasks::create(&db, &json!({ "title": "Bound", "roleCode": "ops" })).unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();

    let bound = links::bind_task_session(
        &db,
        &json!({ "taskId": task_id, "sessionId": "sess-a", "roleCode": "ops" }),
    )
    .unwrap();
    assert_eq!(bound["sessionId"], "sess-a");

    let resolved = links::session_for_task(&db, &json!({ "taskId": task_id })).unwrap();
    assert_eq!(resolved["sessionId"], "sess-a");

    // Rebinding the task to another session replaces the prior link target.
    links::bind_task_session(&db, &json!({ "taskId": task_id, "sessionId": "sess-b" })).unwrap();
    let rebound = links::session_for_task(&db, &json!({ "taskId": task_id })).unwrap();
    assert_eq!(rebound["sessionId"], "sess-b");

    // A missing task cannot be bound.
    let missing =
        links::bind_task_session(&db, &json!({ "taskId": "ghost", "sessionId": "sess-c" }))
            .unwrap_err();
    assert_eq!(missing.kind, "NOT_FOUND");

    // Missing required identifiers are rejected as invalid params.
    let no_session = links::bind_task_session(&db, &json!({ "taskId": task_id })).unwrap_err();
    assert_eq!(no_session.kind, "INVALID_PARAMS");
}

#[test]
fn workflow_trigger_records_run_and_derives_proposed_task() {
    let (_dir, db) = open_db();

    let workflow = workflow::create(
        &db,
        &json!({ "name": "Release Flow", "description": "Cut a release", "triggerType": "webhook" }),
    )
    .unwrap()["workflow"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let triggered = workflow::trigger(
        &db,
        &json!({ "workflowId": workflow, "triggerSource": "webhook", "payload": { "ref": "main" } }),
    )
    .unwrap();

    assert_eq!(triggered["run"]["status"], "running");
    assert_eq!(triggered["run"]["triggerSource"], "webhook");
    assert_eq!(triggered["task"]["source"], "workflow");
    assert_eq!(triggered["task"]["status"], "proposed");
    assert_eq!(triggered["task"]["title"], "Release Flow");

    // A paused workflow cannot be triggered.
    workflow::update(&db, &json!({ "id": workflow, "status": "paused" })).unwrap();
    let paused = workflow::trigger(&db, &json!({ "workflowId": workflow })).unwrap_err();
    assert_eq!(paused.kind, "INVALID_PARAMS");

    let missing = workflow::trigger(&db, &json!({ "workflowId": "nope" })).unwrap_err();
    assert_eq!(missing.kind, "NOT_FOUND");
}

#[test]
fn workflow_trigger_derives_one_task_per_node_and_finishes_run() {
    let (_dir, db) = open_db();

    let workflow = workflow::create(
        &db,
        &json!({
            "name": "Report Flow",
            "description": "Fallback brief",
            "nodesJson": [
                { "label": "Collect", "prompt": "Gather sources" },
                { "label": "Draft", "roleCode": "writer" },
                "Publish"
            ]
        }),
    )
    .unwrap()["workflow"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let triggered = workflow::trigger(&db, &json!({ "workflowId": workflow })).unwrap();
    let tasks = triggered["tasks"].as_array().unwrap();
    assert_eq!(tasks.len(), 3);
    assert_eq!(tasks[0]["title"], "Report Flow · Collect");
    assert_eq!(tasks[0]["description"], "Gather sources");
    assert_eq!(tasks[1]["roleCode"], "writer");
    assert_eq!(tasks[1]["description"], "Fallback brief");
    assert_eq!(tasks[2]["title"], "Report Flow · Publish");

    let run_id = triggered["run"]["id"].as_str().unwrap().to_string();
    let listed = workflow::list_runs(&db, &json!({ "workflowId": workflow })).unwrap();
    let node_count = listed["runs"][0]["resultJson"]["nodeCount"]
        .as_i64()
        .unwrap();
    assert_eq!(node_count, 3);

    let finished = workflow::finish_run(
        &db,
        &json!({ "runId": run_id, "status": "completed", "resultJson": { "summary": "ok" } }),
    )
    .unwrap();
    assert_eq!(finished["run"]["status"], "completed");
    assert!(finished["run"]["finishedAt"].is_string());
    assert_eq!(finished["run"]["resultJson"]["summary"], "ok");

    let missing =
        workflow::finish_run(&db, &json!({ "runId": "ghost", "status": "failed" })).unwrap_err();
    assert_eq!(missing.kind, "NOT_FOUND");
}

#[test]
fn automation_trigger_records_run_and_derives_proposed_task() {
    let (_dir, db) = open_db();

    let automation = automation::create(
        &db,
        &json!({ "name": "Triage", "description": "Triage incoming", "triggerExpr": "on:issue" }),
    )
    .unwrap()["automation"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let triggered = automation::trigger(
        &db,
        &json!({ "automationId": automation, "source": "event", "payload": { "issue": 42 } }),
    )
    .unwrap();

    assert_eq!(triggered["run"]["status"], "running");
    assert_eq!(triggered["task"]["source"], "automation");
    assert_eq!(triggered["task"]["status"], "proposed");

    // A disabled automation cannot be triggered.
    automation::update(&db, &json!({ "id": automation, "enabled": false })).unwrap();
    let disabled = automation::trigger(&db, &json!({ "automationId": automation })).unwrap_err();
    assert_eq!(disabled.kind, "INVALID_PARAMS");

    let missing = automation::trigger(&db, &json!({ "automationId": "nope" })).unwrap_err();
    assert_eq!(missing.kind, "NOT_FOUND");
}

#[test]
fn channel_secret_roundtrips_through_encrypted_store() {
    let (dir, db) = open_db();
    let secrets = SecretStore::open(&dir.path()).unwrap();

    let created = channels::create(
        &db,
        &secrets,
        &json!({ "name": "Feishu", "type": "feishu", "secret": "app-secret-123" }),
    )
    .unwrap();
    let id = created["channel"]["id"].as_str().unwrap().to_string();
    let credential_ref = created["channel"]["credentialRef"]
        .as_str()
        .unwrap()
        .to_string();

    // The plaintext never lands in the channel row or the list response.
    assert!(!credential_ref.contains("app-secret-123"));
    assert!(created["channel"].get("secret").is_none());

    let read = channels::get_secret(&db, &secrets, &json!({ "channelId": id })).unwrap();
    assert_eq!(read["secret"], "app-secret-123");

    // Rotate the secret under the channel's stable reference.
    channels::update(&db, &secrets, &json!({ "id": id, "secret": "rotated-456" })).unwrap();
    let rotated = channels::get_secret(&db, &secrets, &json!({ "channelId": id })).unwrap();
    assert_eq!(rotated["secret"], "rotated-456");

    // Deleting the channel releases the stored credential.
    channels::delete(&db, &secrets, &json!({ "id": id })).unwrap();
    assert!(!secrets.has(&credential_ref));

    // A channel without a stored secret reports null.
    let plain = channels::create(
        &db,
        &secrets,
        &json!({ "name": "Plain", "type": "webhook" }),
    )
    .unwrap();
    let plain_id = plain["channel"]["id"].as_str().unwrap().to_string();
    let empty = channels::get_secret(&db, &secrets, &json!({ "channelId": plain_id })).unwrap();
    assert!(empty["secret"].is_null());
}

#[test]
fn approval_escalation_hands_off_role_and_records_chain() {
    let (_dir, db) = open_db();

    let task = tasks::create(&db, &json!({ "title": "Escalate", "roleCode": "ops" })).unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();
    let first = approvals::create(&db, &json!({ "taskId": task_id, "roleCode": "ops" })).unwrap();
    let first_id = first["approval"]["id"].as_str().unwrap().to_string();

    let handed = approvals::escalate(
        &db,
        &json!({ "id": first_id, "nextRoleCode": "lead", "note": "needs higher review" }),
    )
    .unwrap();
    let second_id = handed["approval"]["id"].as_str().unwrap().to_string();
    assert_eq!(handed["previousApprovalId"], first_id);
    assert_eq!(handed["approval"]["roleCode"], "lead");
    assert_eq!(handed["approval"]["escalationLevel"], 1);
    let path = handed["approval"]["escalationPath"].as_array().unwrap();
    assert_eq!(path.len(), 1);
    assert_eq!(path[0]["roleCode"], "ops");

    // The archived first gate keeps its record under the escalated status.
    let archived = approvals::list(&db, &json!({ "status": "escalated" })).unwrap();
    assert_eq!(archived["approvals"].as_array().unwrap().len(), 1);
    assert_eq!(archived["approvals"][0]["id"], first_id);

    // Walk up to the configured maximum level (level 3), then one more hop is rejected.
    let third =
        approvals::escalate(&db, &json!({ "id": second_id, "nextRoleCode": "director" })).unwrap();
    let third_id = third["approval"]["id"].as_str().unwrap().to_string();
    assert_eq!(third["approval"]["escalationLevel"], 2);

    let fourth =
        approvals::escalate(&db, &json!({ "id": third_id, "nextRoleCode": "cfo" })).unwrap();
    assert_eq!(fourth["approval"]["escalationLevel"], 3);
    let fourth_id = fourth["approval"]["id"].as_str().unwrap().to_string();

    let over_limit =
        approvals::escalate(&db, &json!({ "id": fourth_id, "nextRoleCode": "board" })).unwrap_err();
    assert_eq!(over_limit.kind, "INVALID_PARAMS");
}

#[test]
fn approval_escalation_rejects_non_pending_gate() {
    let (_dir, db) = open_db();

    let task = tasks::create(&db, &json!({ "title": "Decide me" })).unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();
    let gate = approvals::create(&db, &json!({ "taskId": task_id, "roleCode": "ops" })).unwrap();
    let gate_id = gate["approval"]["id"].as_str().unwrap().to_string();
    approvals::decide(&db, &json!({ "id": gate_id, "decision": "approved" })).unwrap();

    let error =
        approvals::escalate(&db, &json!({ "id": gate_id, "nextRoleCode": "lead" })).unwrap_err();
    assert_eq!(error.kind, "INVALID_PARAMS");
}

#[test]
fn approval_sweep_expires_past_deadline_gates() {
    let (_dir, db) = open_db();

    let task = tasks::create(&db, &json!({ "title": "Sweep me" })).unwrap();
    let task_id = task["task"]["id"].as_str().unwrap().to_string();
    let gate = approvals::create(&db, &json!({ "taskId": task_id, "roleCode": "ops" })).unwrap();
    let gate_id = gate["approval"]["id"].as_str().unwrap().to_string();

    // Push the deadline into the past so the sweep must close it out.
    db.conn()
        .execute(
            "UPDATE orchestration_approvals SET expires_at = ?1 WHERE id = ?2",
            rusqlite::params![1i64, gate_id],
        )
        .unwrap();

    let swept = approvals::sweep(&db, &json!({})).unwrap();
    assert_eq!(swept["expired"], 1);

    let listed = approvals::list(&db, &json!({ "status": "timeout" })).unwrap();
    assert_eq!(listed["approvals"].as_array().unwrap().len(), 1);
}
