use super::{create_migration_backup, Connection, Context, Path, Result};
use rusqlite::Transaction;

/// v30 adds the orchestration domain tables (roles, departments, tasks,
/// approvals). The DDL lives in `orchestration::schema.sql` and is shared with
/// the fresh-schema path, so a migrated database and a new one cannot drift
/// apart. Re-running it is safe: every statement is `IF NOT EXISTS`.
fn migrate_v29_to_v30_tx(tx: &Transaction<'_>) -> Result<()> {
    tx.execute_batch(crate::orchestration::SCHEMA)?;
    tx.pragma_update(None, "user_version", 30i64)?;
    Ok(())
}

pub(crate) fn migrate_v29_to_v30(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 29)?;
    let tx = conn.unchecked_transaction()?;
    migrate_v29_to_v30_tx(&tx)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v29 to v30 migration; backup {} remains",
            backup.display()
        )
    })?;
    Ok(())
}

/// v31 adds the workflow definition and run-history tables to the orchestration
/// domain. The DDL shares `orchestration::SCHEMA` with the fresh path, and every
/// statement is `IF NOT EXISTS`, so re-running is safe.
pub(crate) fn migrate_v30_to_v31(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 30)?;
    let tx = conn.unchecked_transaction()?;
    tx.execute_batch(crate::orchestration::SCHEMA)?;
    tx.pragma_update(None, "user_version", 31i64)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v30 to v31 migration; backup {} remains",
            backup.display()
        )
    })?;
    Ok(())
}

/// v32 adds the automation rules and run-history tables. The DDL shares
/// `orchestration::SCHEMA` with the fresh path; every statement is `IF NOT EXISTS`.
pub(crate) fn migrate_v31_to_v32(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 31)?;
    let tx = conn.unchecked_transaction()?;
    tx.execute_batch(crate::orchestration::SCHEMA)?;
    tx.pragma_update(None, "user_version", 32i64)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v31 to v32 migration; backup {} remains",
            backup.display()
        )
    })?;
    Ok(())
}

/// v33 adds the orchestration session ownership link. The DDL shares
/// `orchestration::SCHEMA` with the fresh path; every statement is `IF NOT EXISTS`.
pub(crate) fn migrate_v32_to_v33(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 32)?;
    let tx = conn.unchecked_transaction()?;
    tx.execute_batch(crate::orchestration::SCHEMA)?;
    tx.pragma_update(None, "user_version", 33i64)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v32 to v33 migration; backup {} remains",
            backup.display()
        )
    })?;
    Ok(())
}

/// v34 adds the IM/messaging channel definitions and delivery run history. The
/// DDL shares `orchestration::SCHEMA` with the fresh path; every statement is
/// `IF NOT EXISTS`. Credentials stay in the host credential store and are only
/// referenced by `credential_ref`.
pub(crate) fn migrate_v33_to_v34(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 33)?;
    let tx = conn.unchecked_transaction()?;
    tx.execute_batch(crate::orchestration::SCHEMA)?;
    tx.pragma_update(None, "user_version", 34i64)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v33 to v34 migration; backup {} remains",
            backup.display()
        )
    })?;
    Ok(())
}

/// v35 adds the approval deadline column (`expires_at`) so pending gates can be
/// expired or escalated. Existing approvals keep a NULL deadline (no timeout);
/// the ALTER is guarded so a re-run or fresh schema cannot fail on the column
/// already existing.
pub(crate) fn migrate_v34_to_v35(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 34)?;
    let tx = conn.unchecked_transaction()?;
    let column_exists: i64 = tx.query_row(
        "SELECT COUNT(*) FROM pragma_table_info('orchestration_approvals') WHERE name = 'expires_at'",
        [],
        |row| row.get(0),
    )?;
    if column_exists == 0 {
        tx.execute(
            "ALTER TABLE orchestration_approvals ADD COLUMN expires_at INTEGER",
            [],
        )?;
    }
    tx.execute_batch(crate::orchestration::SCHEMA)?;
    tx.pragma_update(None, "user_version", 35i64)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v34 to v35 migration; backup {} remains",
            backup.display()
        )
    })?;
    Ok(())
}

/// v36 adds the approval escalation columns: `escalation_level` tracks how many
/// times a gate has been handed up the chain, and `escalation_path` records the
/// prior role nodes. Both ALTERs are guarded so a re-run or fresh schema cannot
/// fail on columns that already exist.
pub(crate) fn migrate_v35_to_v36(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 35)?;
    let tx = conn.unchecked_transaction()?;
    let level_exists: i64 = tx.query_row(
        "SELECT COUNT(*) FROM pragma_table_info('orchestration_approvals') WHERE name = 'escalation_level'",
        [],
        |row| row.get(0),
    )?;
    if level_exists == 0 {
        tx.execute(
            "ALTER TABLE orchestration_approvals ADD COLUMN escalation_level INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
    }
    let path_exists: i64 = tx.query_row(
        "SELECT COUNT(*) FROM pragma_table_info('orchestration_approvals') WHERE name = 'escalation_path'",
        [],
        |row| row.get(0),
    )?;
    if path_exists == 0 {
        tx.execute(
            "ALTER TABLE orchestration_approvals ADD COLUMN escalation_path TEXT NOT NULL DEFAULT '[]'",
            [],
        )?;
    }
    tx.execute_batch(crate::orchestration::SCHEMA)?;
    tx.pragma_update(None, "user_version", 36i64)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v35 to v36 migration; backup {} remains",
            backup.display()
        )
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    const ORCHESTRATION_TABLES: [&str; 11] = [
        "orchestration_roles",
        "orchestration_departments",
        "orchestration_tasks",
        "orchestration_approvals",
        "orchestration_workflows",
        "orchestration_workflow_runs",
        "orchestration_automations",
        "orchestration_automation_runs",
        "orchestration_session_links",
        "orchestration_channels",
        "orchestration_channel_runs",
    ];

    fn table_count(db: &Database, name: &str) -> i64 {
        db.conn()
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master
                   WHERE type = 'table' AND name = ?1",
                [name],
                |row| row.get(0),
            )
            .unwrap()
    }

    #[test]
    fn fresh_database_has_the_orchestration_tables() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("fresh.sqlite")).unwrap();
        let version: i64 = db
            .conn()
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, crate::db::SCHEMA_VERSION);
        for table in ORCHESTRATION_TABLES {
            assert_eq!(table_count(&db, table), 1, "{table} must exist");
        }
    }

    #[test]
    fn open_migrates_a_v29_database_in_one_launch() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("open-v29.sqlite");
        let db = Database::open(&path).unwrap();
        for table in ORCHESTRATION_TABLES {
            db.conn()
                .execute_batch(&format!("DROP TABLE IF EXISTS {table};"))
                .unwrap();
        }
        db.conn()
            .pragma_update(None, "user_version", 29i64)
            .unwrap();
        drop(db);

        // The open path must accept v29 and walk the v29→v30→…→v37→v38
        // hops, not treat it as newer than supported.
        let reopened = Database::open(&path).unwrap();
        let version: i64 = reopened
            .conn()
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, crate::db::SCHEMA_VERSION);
        for table in ORCHESTRATION_TABLES {
            assert_eq!(
                table_count(&reopened, table),
                1,
                "{table} must be recreated"
            );
        }
    }

    #[test]
    fn migration_stamps_v30_and_keeps_existing_rows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("v29.sqlite");
        let db = Database::open(&path).unwrap();
        // Seed a pre-existing unrelated row to prove the hop does not wipe data.
        db.conn()
            .execute(
                "INSERT INTO kv (ns, key, value_json, updated_at)
                 VALUES ('seed', 'kept', '\"yes\"', 0)",
                [],
            )
            .unwrap();
        for table in ORCHESTRATION_TABLES {
            db.conn()
                .execute_batch(&format!("DROP TABLE IF EXISTS {table};"))
                .unwrap();
        }
        db.conn()
            .pragma_update(None, "user_version", 29i64)
            .unwrap();
        migrate_v29_to_v30(db.conn(), &path).unwrap();

        let version: i64 = db
            .conn()
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 30);
        for table in ORCHESTRATION_TABLES {
            assert_eq!(table_count(&db, table), 1);
        }
        let kept: String = db
            .conn()
            .query_row(
                "SELECT value_json FROM kv WHERE ns = 'seed' AND key = 'kept'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(kept, "\"yes\"");
    }
}
