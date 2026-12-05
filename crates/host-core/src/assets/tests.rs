use super::*;
use serde_json::json;

fn open_db() -> (tempfile::TempDir, Database) {
    let dir = tempfile::tempdir().expect("temp dir");
    let db = Database::open(&dir.path().join("test.sqlite")).expect("open db");
    (dir, db)
}

#[test]
fn profile_create_list_update_delete_roundtrip() {
    let (_dir, db) = open_db();

    let created = profile::create(
        &db,
        &json!({
            "scope": "project",
            "projectPath": "demo",
            "subjectType": "user",
            "subjectCode": "u1",
            "title": "User profile",
            "summary": "First impression",
            "basicJson": { "name": "Ada" }
        }),
    )
    .unwrap();
    assert_eq!(created["profile"]["title"], "User profile");
    assert_eq!(created["profile"]["basicJson"]["name"], "Ada");

    let listed = profile::list(&db, &json!({ "subjectCode": "u1" })).unwrap();
    assert_eq!(listed["profiles"].as_array().unwrap().len(), 1);

    // Same subject tuple collides on the unique index.
    let duplicate = profile::create(
        &db,
        &json!({
            "projectPath": "demo",
            "subjectType": "user",
            "subjectCode": "u1",
            "title": "dup"
        }),
    )
    .unwrap_err();
    assert_eq!(duplicate.kind, "INVALID_PARAMS");

    profile::update(
        &db,
        &json!({ "id": created["profile"]["id"], "title": "Updated", "summary": "Refined" }),
    )
    .unwrap();
    let after = profile::list(&db, &json!({})).unwrap();
    assert_eq!(after["profiles"][0]["title"], "Updated");
    assert_eq!(after["profiles"][0]["summary"], "Refined");

    profile::delete(&db, &json!({ "id": created["profile"]["id"] })).unwrap();
    let empty = profile::list(&db, &json!({})).unwrap();
    assert_eq!(empty["profiles"].as_array().unwrap().len(), 0);
}

#[test]
fn profile_rejects_invalid_scope() {
    let (_dir, db) = open_db();
    let error = profile::create(&db, &json!({ "title": "x", "scope": "bogus" })).unwrap_err();
    assert_eq!(error.kind, "INVALID_PARAMS");
}

#[test]
fn affect_records_timeline_entries_and_validates_intensity() {
    let (_dir, db) = open_db();

    let created = affect::create(
        &db,
        &json!({
            "subjectType": "user",
            "subjectCode": "u1",
            "valence": "positive",
            "intensity": 4,
            "note": "good session",
            "sourceSessionId": "s1"
        }),
    )
    .unwrap();
    assert_eq!(created["affect"]["valence"], "positive");
    assert_eq!(created["affect"]["intensity"], 4);

    let listed = affect::list(&db, &json!({ "valence": "positive" })).unwrap();
    assert_eq!(listed["affects"].as_array().unwrap().len(), 1);

    let too_high = affect::create(&db, &json!({ "intensity": 9 })).unwrap_err();
    assert_eq!(too_high.kind, "INVALID_PARAMS");

    let bad_valence = affect::create(&db, &json!({ "valence": "meh" })).unwrap_err();
    assert_eq!(bad_valence.kind, "INVALID_PARAMS");

    affect::delete(&db, &json!({ "id": created["affect"]["id"] })).unwrap();
    let empty = affect::list(&db, &json!({})).unwrap();
    assert_eq!(empty["affects"].as_array().unwrap().len(), 0);
}

#[test]
fn experience_roundtrip_preserves_tags_and_reuse_count() {
    let (_dir, db) = open_db();

    let created = experience::create(
        &db,
        &json!({
            "projectPath": "demo",
            "title": "Decompose tasks",
            "body": "Break work into subtasks",
            "tags": ["planning", "tasks"],
            "sourceTaskId": "t1",
            "sourceSessionId": "s1"
        }),
    )
    .unwrap();
    assert_eq!(created["experience"]["reuseCount"], 0);
    assert_eq!(
        created["experience"]["tagsJson"],
        json!(["planning", "tasks"])
    );

    let listed = experience::list(&db, &json!({ "status": "active" })).unwrap();
    assert_eq!(listed["experiences"].as_array().unwrap().len(), 1);

    experience::update(
        &db,
        &json!({
            "id": created["experience"]["id"],
            "reuseCount": 3,
            "status": "archived",
            "tags": ["planning"]
        }),
    )
    .unwrap();
    let after = experience::list(&db, &json!({})).unwrap();
    assert_eq!(after["experiences"][0]["reuseCount"], 3);
    assert_eq!(after["experiences"][0]["status"], "archived");
    assert_eq!(after["experiences"][0]["tagsJson"], json!(["planning"]));

    experience::delete(&db, &json!({ "id": created["experience"]["id"] })).unwrap();
    let empty = experience::list(&db, &json!({})).unwrap();
    assert_eq!(empty["experiences"].as_array().unwrap().len(), 0);
}

#[test]
fn journal_stores_period_and_related_experiences() {
    let (_dir, db) = open_db();

    let created = journal::create(
        &db,
        &json!({
            "projectPath": "demo",
            "periodStart": 1_700_000_000_000_i64,
            "periodEnd": 1_700_100_000_000_i64,
            "summary": "Steady week",
            "improvements": ["tighten approvals"],
            "relatedExperienceIds": ["exp-1"]
        }),
    )
    .unwrap();
    assert_eq!(created["journal"]["summary"], "Steady week");
    assert_eq!(
        created["journal"]["relatedExperienceIdsJson"],
        json!(["exp-1"])
    );

    let listed = journal::list(&db, &json!({ "projectPath": "demo" })).unwrap();
    assert_eq!(listed["journals"].as_array().unwrap().len(), 1);

    journal::delete(&db, &json!({ "id": created["journal"]["id"] })).unwrap();
    let empty = journal::list(&db, &json!({})).unwrap();
    assert_eq!(empty["journals"].as_array().unwrap().len(), 0);
}

#[test]
fn benchmark_records_score_and_validates_module() {
    let (_dir, db) = open_db();

    let created = benchmark::create(
        &db,
        &json!({
            "projectPath": "demo",
            "module": "quality",
            "metricKey": "test-pass-rate",
            "metricLabel": "Test pass rate",
            "score": 0.92,
            "status": "pass",
            "detailJson": { "suite": "unit" },
            "sourceRunId": "run-1"
        }),
    )
    .unwrap();
    assert_eq!(created["benchmark"]["score"], 0.92);
    assert_eq!(created["benchmark"]["detailJson"]["suite"], "unit");

    let listed = benchmark::list(&db, &json!({ "module": "quality" })).unwrap();
    assert_eq!(listed["benchmarks"].as_array().unwrap().len(), 1);

    let bad_module =
        benchmark::create(&db, &json!({ "metricKey": "x", "module": "marketing" })).unwrap_err();
    assert_eq!(bad_module.kind, "INVALID_PARAMS");

    benchmark::delete(&db, &json!({ "id": created["benchmark"]["id"] })).unwrap();
    let empty = benchmark::list(&db, &json!({})).unwrap();
    assert_eq!(empty["benchmarks"].as_array().unwrap().len(), 0);
}

#[test]
fn handle_returns_method_not_found_for_unknown_asset_call() {
    let (_dir, db) = open_db();
    let error = handle(&db, "assets.bogus", &json!({})).unwrap_err();
    assert_eq!(error.code, 1003);
    assert_eq!(error.kind, "METHOD_NOT_FOUND");
}
