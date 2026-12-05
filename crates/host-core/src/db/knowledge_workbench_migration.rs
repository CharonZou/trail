use super::{create_migration_backup, Connection, Context, Path, Result};
use rusqlite::Transaction;

/// v38 stores the extracted document body (`content_md`) next to the chunks that
/// already back keyword and vector search. Chunks overlap by 200 characters and
/// hard-split long paragraphs, so a preview rebuilt from them repeats text and
/// breaks code blocks; a reading surface needs the original text.
///
/// Rows that predate v38 keep `content_state = 'legacy'` and are backfilled by
/// `knowledge.getDocumentContent` on first open (re-extract from `source_path`,
/// or a de-duplicating chunk join when the source file is gone).
/// One entry per column so a database that already carries some of them (for
/// instance a test fixture built from the current schema and stamped v37) is
/// repaired instead of failing on the first duplicate ALTER.
const COLUMNS: &[(&str, &str)] = &[
    (
        "content_md",
        "ALTER TABLE knowledge_documents ADD COLUMN content_md TEXT NOT NULL DEFAULT ''",
    ),
    (
        "content_state",
        "ALTER TABLE knowledge_documents ADD COLUMN content_state TEXT NOT NULL DEFAULT 'legacy'
           CHECK (content_state IN ('legacy', 'ready', 'failed'))",
    ),
    (
        "content_kind",
        "ALTER TABLE knowledge_documents ADD COLUMN content_kind TEXT NOT NULL DEFAULT 'text'
           CHECK (content_kind IN ('markdown', 'text', 'pdf-text', 'office-text'))",
    ),
    (
        "char_count",
        "ALTER TABLE knowledge_documents ADD COLUMN char_count INTEGER NOT NULL DEFAULT 0",
    ),
];

fn has_column(tx: &Transaction<'_>, column: &str) -> Result<bool> {
    let exists: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('knowledge_documents') WHERE name = ?1)",
        [column],
        |row| row.get(0),
    )?;
    Ok(exists)
}

fn migrate_v37_to_v38_tx(tx: &Transaction<'_>) -> Result<()> {
    for (column, ddl) in COLUMNS {
        if !has_column(tx, column)? {
            tx.execute(ddl, [])?;
        }
    }
    tx.pragma_update(None, "user_version", 38i64)?;
    Ok(())
}

pub(crate) fn migrate_v37_to_v38(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 37)?;
    let tx = conn.unchecked_transaction()?;
    migrate_v37_to_v38_tx(&tx)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v37 to v38 migration; backup {} remains",
            backup.display()
        )
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[test]
    fn fresh_database_has_the_document_body_columns() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("fresh.sqlite")).unwrap();
        let version: i64 = db
            .conn()
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, crate::db::SCHEMA_VERSION);
        for column in ["content_md", "content_state", "content_kind", "char_count"] {
            let count: i64 = db
                .conn()
                .query_row(
                    &format!(
                        "SELECT COUNT(*) FROM pragma_table_info('knowledge_documents')
                           WHERE name = ?1"
                    ),
                    [column],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(count, 1, "knowledge_documents.{column} must exist");
        }
    }

    #[test]
    fn migrating_a_v37_database_keeps_documents_and_marks_body_legacy() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("v37.sqlite");
        let db = Database::open(&path).unwrap();
        db.conn()
            .pragma_update(None, "user_version", 37i64)
            .unwrap();
        db.conn()
            .execute_batch(
                "INSERT INTO knowledge_libraries
                   (id, name, description, semantic_enabled, created_at, updated_at)
                 VALUES ('lib', 'L', '', 0, 1, 1);
                 INSERT INTO knowledge_documents
                   (id, library_id, title, media_type, byte_size, status, chunk_count,
                    content_hash, created_at, updated_at)
                 VALUES ('doc', 'lib', 'D', 'text/plain', 3, 'ready', 1, 'hash', 1, 1);
                 INSERT INTO knowledge_chunks
                   (library_id, document_id, ordinal, text, char_count)
                 VALUES ('lib', 'doc', 0, 'abc', 3);",
            )
            .unwrap();

        migrate_v37_to_v38(db.conn(), &path).unwrap();

        let version: i64 = db
            .conn()
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 38);
        let (state, body, count): (String, String, i64) = db
            .conn()
            .query_row(
                "SELECT content_state, content_md, chunk_count FROM knowledge_documents
                  WHERE id = 'doc'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(state, "legacy");
        assert_eq!(body, "");
        assert_eq!(count, 1, "existing chunks must survive the migration");
    }

    /// Test fixtures build the current schema and then stamp an old version,
    /// so the columns already exist when the migration runs. The per-column
    /// guard must repair the stamp instead of failing on a duplicate column.
    #[test]
    fn a_restamped_database_that_already_has_the_columns_is_repaired() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("restamped.sqlite");
        let db = Database::open(&path).unwrap();
        db.conn()
            .pragma_update(None, "user_version", 37i64)
            .unwrap();
        migrate_v37_to_v38(db.conn(), &path).unwrap();
        let version: i64 = db
            .conn()
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 38);
        let columns: i64 = db
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('knowledge_documents')
                  WHERE name IN ('content_md', 'content_state', 'content_kind', 'char_count')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(columns, 4);
    }

    /// A backup is only meaningful for the version being upgraded, so running
    /// the migration again at v38 refuses rather than overwriting the backup.
    #[test]
    fn migration_is_not_applied_twice() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("double.sqlite");
        let db = Database::open(&path).unwrap();
        db.conn()
            .pragma_update(None, "user_version", 37i64)
            .unwrap();
        migrate_v37_to_v38(db.conn(), &path).unwrap();
        assert!(migrate_v37_to_v38(db.conn(), &path).is_err());
    }
}
