use super::{create_migration_backup, Connection, Context, Path, Result};
use rusqlite::Transaction;

/// v37 adds the asset center tables: profile, affect, experience, journal
/// (reflection) and benchmark (evaluation snapshot). The DDL shares
/// `assets::SCHEMA` with the fresh-schema path, so a migrated database and a
/// new one cannot drift apart. Every statement is `IF NOT EXISTS`, so re-running
/// is safe.
pub(crate) fn migrate_v36_to_v37(conn: &Connection, path: &Path) -> Result<()> {
    let backup = create_migration_backup(conn, path, 36)?;
    let tx = conn.unchecked_transaction()?;
    tx.execute_batch(crate::assets::SCHEMA)?;
    tx.pragma_update(None, "user_version", 37i64)?;
    tx.commit().with_context(|| {
        format!(
            "commit schema v36 to v37 migration; backup {} remains",
            backup.display()
        )
    })?;
    Ok(())
}
