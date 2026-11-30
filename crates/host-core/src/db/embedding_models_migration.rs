use super::{create_migration_backup, Connection, Context, Path, Result};
use rusqlite::Transaction;

/// v31 makes embedding models first-class settings rows instead of a
/// provider + model pair copied into every knowledge library.
///
/// A row is either `cloud` (an OpenAI-compatible `/embeddings` endpoint, with
/// its own base URL, key and model) or `local` (a sentence-transformers
/// checkpoint the desktop runtime loads through ONNX). Libraries keep their
/// historical `embedding_provider_id` / `embedding_model` columns so rows
/// created before v31 keep working; new libraries bind `embedding_model_id`.
const CREATE_MODELS_TABLE: &str = r#"
CREATE TABLE IF NOT EXISTS embedding_models (
  id            TEXT PRIMARY KEY NOT NULL,
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('cloud', 'local')),
  -- Cloud rows: either `provider_id` (reuse a configured service) or a
  -- standalone base_url + secret_ref.
  provider_id   TEXT,
  base_url      TEXT,
  model         TEXT NOT NULL,
  dimension     INTEGER,
  secret_ref    TEXT,
  headers_json  TEXT NOT NULL DEFAULT '{}',
  -- Local rows: a Hugging Face repository or an absolute directory the user
  -- already downloaded.
  repo_id       TEXT,
  local_path    TEXT,
  dtype         TEXT,
  is_default    INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_embedding_models_one_default
  ON embedding_models(is_default) WHERE is_default = 1;
ALTER TABLE knowledge_libraries ADD COLUMN embedding_model_id TEXT;
"#;

fn migrate_v30_to_v31_tx(tx: &Transaction<'_>) -> Result<()> {
    tx.execute_batch(CREATE_MODELS_TABLE)?;
    tx.pragma_update(None, "user_version", 31i64)?;
    Ok(())
}

pub(crate) fn migrate_v30_to_v31(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 30)?;
    let tx = conn.unchecked_transaction()?;
    migrate_v30_to_v31_tx(&tx)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v30 to v31 migration; backup {} remains",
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
    fn fresh_database_has_embedding_models_and_the_library_binding() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("fresh.sqlite")).unwrap();
        for (table, column) in [
            ("embedding_models", "kind"),
            ("embedding_models", "repo_id"),
            ("embedding_models", "secret_ref"),
            ("knowledge_libraries", "embedding_model_id"),
        ] {
            let query =
                format!("SELECT COUNT(*) FROM pragma_table_info('{table}') WHERE name = ?1");
            let count: i64 = db
                .conn()
                .query_row(&query, [column], |row| row.get(0))
                .unwrap();
            assert_eq!(count, 1, "{table}.{column} must exist");
        }
    }

    #[test]
    fn migrating_a_v30_database_keeps_libraries_and_adds_the_binding() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("v30.sqlite");
        let db = Database::open(&path).unwrap();
        // Reproduce a v30 file: no vector-model table, no library binding.
        db.conn()
            .execute_batch(
                "DROP TABLE embedding_models;
                 ALTER TABLE knowledge_libraries DROP COLUMN embedding_model_id;
                 INSERT INTO knowledge_libraries
                   (id, name, description, semantic_enabled, created_at, updated_at)
                 VALUES ('lib', 'L', '', 0, 1, 1);
                 PRAGMA user_version = 30;",
            )
            .unwrap();

        migrate_v30_to_v31(db.conn(), &path).unwrap();

        let version: i64 = db
            .conn()
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 31);
        let (name, binding): (String, Option<String>) = db
            .conn()
            .query_row(
                "SELECT name, embedding_model_id FROM knowledge_libraries WHERE id = 'lib'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(name, "L");
        assert_eq!(binding, None);
    }
}
