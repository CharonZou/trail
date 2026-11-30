//! Embedding models: first-class cloud/local settings rows (schema v31).
//!
//! A cloud row either reuses a configured provider (its base URL, protocol and
//! secret) or carries its own OpenAI-compatible base URL and key. A local row
//! names a sentence-transformers checkpoint the desktop runtime loads through
//! ONNX; host-core never loads model weights itself, it only records the row
//! and refuses to pretend a local model can be called over HTTP.

use super::{optional_str, require_str, KnowledgeError};
use crate::db::{ms_to_ts, now_ms, Database};
use crate::secrets::SecretStore;
use crate::state::AppState;
use rusqlite::params;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::Arc;
use tokio::sync::Mutex;

const MAX_NAME_CHARS: usize = 120;
const MAX_MODEL_CHARS: usize = 240;
const MAX_BASE_URL_CHARS: usize = 2_000;
const MAX_PATH_CHARS: usize = 4_000;
const KINDS: [&str; 2] = ["cloud", "local"];

pub(crate) const LOCAL_MODEL_ERROR_KIND: &str = "LOCAL_EMBEDDING_MODEL";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddingModel {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub provider_id: Option<String>,
    pub base_url: Option<String>,
    pub model: String,
    pub dimension: Option<i64>,
    pub repo_id: Option<String>,
    pub local_path: Option<String>,
    pub dtype: Option<String>,
    /// True when this row stores its own key (standalone cloud rows).
    pub has_secret: bool,
    pub is_default: bool,
    pub created_at: String,
    pub updated_at: String,
}

/// The subset retrieval needs. Kept separate from the wire record so a caller
/// cannot accidentally read a secret reference.
pub(crate) struct EmbeddingModelRow {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub provider_id: Option<String>,
    pub base_url: Option<String>,
    pub model: String,
    pub dimension: Option<i64>,
    pub repo_id: Option<String>,
    pub local_path: Option<String>,
    pub dtype: Option<String>,
    pub is_default: bool,
    secret_ref: Option<String>,
    headers: BTreeMap<String, String>,
}

impl EmbeddingModelRow {
    pub(crate) fn is_local(&self) -> bool {
        self.kind == "local"
    }
}

fn secret_ref(id: &str) -> String {
    format!("embedding_model:{id}")
}

fn read_headers(raw: &str) -> BTreeMap<String, String> {
    serde_json::from_str::<BTreeMap<String, String>>(raw).unwrap_or_default()
}

const MODEL_COLUMNS: &str = "id, name, kind, provider_id, base_url, model, dimension, \
                             repo_id, local_path, dtype, secret_ref, headers_json, \
                             is_default, created_at, updated_at";

pub(crate) fn get_model(
    db: &Database,
    id: &str,
) -> Result<Option<EmbeddingModelRow>, KnowledgeError> {
    let sql = format!("SELECT {MODEL_COLUMNS} FROM embedding_models WHERE id = ?1");
    Ok(db
        .conn()
        .prepare_cached(&sql)?
        .query_row(params![id], map_row)
        .ok())
}

fn map_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<EmbeddingModelRow> {
    Ok(EmbeddingModelRow {
        id: row.get(0)?,
        name: row.get(1)?,
        kind: row.get(2)?,
        provider_id: row.get(3)?,
        base_url: row.get(4)?,
        model: row.get(5)?,
        dimension: row.get(6)?,
        repo_id: row.get(7)?,
        local_path: row.get(8)?,
        dtype: row.get(9)?,
        secret_ref: row.get(10)?,
        headers: read_headers(&row.get::<_, String>(11)?),
        is_default: row.get::<_, i64>(12)? == 1,
    })
}

fn timestamps(id: &str, db: &Database) -> (i64, i64) {
    db.conn()
        .query_row(
            "SELECT created_at, updated_at FROM embedding_models WHERE id = ?1",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap_or((now_ms(), now_ms()))
}

fn to_wire(db: &Database, secrets: &SecretStore, row: &EmbeddingModelRow) -> EmbeddingModel {
    let has_secret = row
        .secret_ref
        .as_deref()
        .map(|reference| secrets.has(reference))
        .unwrap_or(false);
    let (created_at, updated_at) = timestamps(&row.id, db);
    EmbeddingModel {
        id: row.id.clone(),
        name: row.name.clone(),
        kind: row.kind.clone(),
        provider_id: row.provider_id.clone(),
        base_url: row.base_url.clone(),
        model: row.model.clone(),
        dimension: row.dimension,
        repo_id: row.repo_id.clone(),
        local_path: row.local_path.clone(),
        dtype: row.dtype.clone(),
        has_secret,
        is_default: row.is_default,
        created_at: ms_to_ts(created_at),
        updated_at: ms_to_ts(updated_at),
    }
}

fn list(db: &Database, secrets: &SecretStore) -> Result<Value, KnowledgeError> {
    let sql = format!(
        "SELECT {MODEL_COLUMNS} FROM embedding_models \
         ORDER BY is_default DESC, created_at DESC"
    );
    let mut statement = db.conn().prepare_cached(&sql)?;
    let rows = statement
        .query_map([], map_row)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let models = rows
        .iter()
        .map(|row| to_wire(db, secrets, row))
        .collect::<Vec<_>>();
    Ok(json!({ "models": models }))
}

fn clamp(value: &str, label: &str, max: usize) -> Result<String, KnowledgeError> {
    let value = value.trim();
    if value.is_empty() {
        return Err(KnowledgeError::invalid(format!("{label} required")));
    }
    if value.chars().count() > max {
        return Err(KnowledgeError::invalid(format!("{label} is too long")));
    }
    Ok(value.to_string())
}

/// An embedding endpoint must be a real HTTP(S) origin. A `file:` or other
/// scheme would make the host read local state instead of calling a service.
fn clamp_base_url(value: &str) -> Result<String, KnowledgeError> {
    let value = clamp(value, "base URL", MAX_BASE_URL_CHARS)?;
    let trimmed = value.trim_end_matches('/').to_string();
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return Err(KnowledgeError::invalid(
            "base URL must start with http:// or https://",
        ));
    }
    Ok(trimmed)
}

fn clamp_kind(value: &str) -> Result<String, KnowledgeError> {
    if KINDS.iter().any(|kind| *kind == value) {
        Ok(value.to_string())
    } else {
        Err(KnowledgeError::invalid("kind must be cloud or local"))
    }
}

struct Draft {
    name: String,
    kind: String,
    provider_id: Option<String>,
    base_url: Option<String>,
    model: String,
    dimension: Option<i64>,
    repo_id: Option<String>,
    local_path: Option<String>,
    dtype: Option<String>,
    api_key: Option<String>,
    headers: Option<Value>,
    set_default: bool,
}

fn dimension_param(params: &Value) -> Result<Option<i64>, KnowledgeError> {
    match params.get("dimension") {
        None | Some(Value::Null) => Ok(None),
        Some(value) => match value.as_i64() {
            Some(number) if (1..=32_768).contains(&number) => Ok(Some(number)),
            _ => Err(KnowledgeError::invalid(
                "dimension must be a positive integer",
            )),
        },
    }
}

fn read_draft(params: &Value) -> Result<Draft, KnowledgeError> {
    let kind = clamp_kind(require_str(params, "kind")?)?;
    let name = match optional_str(params, "name") {
        Some(value) => clamp(&value, "name", MAX_NAME_CHARS)?,
        None => match optional_str(params, "model") {
            Some(value) => value.chars().take(MAX_NAME_CHARS).collect(),
            None => return Err(KnowledgeError::invalid("name required")),
        },
    };
    let mut provider_id = optional_str(params, "providerId");
    let mut base_url = None;
    let model;
    let repo_id;
    let local_path;
    match kind.as_str() {
        "cloud" => {
            if let Some(raw) = optional_str(params, "baseUrl") {
                base_url = Some(clamp_base_url(&raw)?);
            }
            model = Some(clamp(
                require_str(params, "model")?,
                "model",
                MAX_MODEL_CHARS,
            )?);
            if provider_id.is_none() && base_url.is_none() {
                return Err(KnowledgeError::invalid(
                    "a cloud model needs a provider or a base URL",
                ));
            }
            // A provider already names the endpoint; keeping both would make
            // the row ambiguous about where the key is sent.
            if provider_id.is_some() {
                base_url = None;
            }
            repo_id = None;
            local_path = None;
        }
        "local" => {
            provider_id = None;
            base_url = None;
            repo_id = optional_str(params, "repoId");
            local_path = optional_str(params, "localPath")
                .map(|value| {
                    let trimmed = value.trim().to_string();
                    if trimmed.chars().count() > MAX_PATH_CHARS {
                        Err(KnowledgeError::invalid("local path is too long"))
                    } else {
                        Ok(trimmed)
                    }
                })
                .transpose()?;
            let label = repo_id
                .clone()
                .or_else(|| local_path.clone())
                .unwrap_or_default();
            if label.is_empty() {
                return Err(KnowledgeError::invalid(
                    "a local model needs a repository or a directory",
                ));
            }
            model = Some(clamp(&label, "model", MAX_MODEL_CHARS)?);
        }
        _ => unreachable!("kind was validated"),
    }
    let headers = match params.get("headers") {
        None | Some(Value::Null) => None,
        Some(Value::Object(_)) => Some(params["headers"].clone()),
        Some(_) => {
            return Err(KnowledgeError::invalid("headers must be an object"));
        }
    };
    Ok(Draft {
        name,
        kind,
        provider_id,
        base_url,
        model: model.unwrap_or_default(),
        dimension: dimension_param(params)?,
        repo_id,
        local_path,
        dtype: optional_str(params, "dtype"),
        api_key: optional_str(params, "apiKey"),
        headers,
        set_default: params
            .get("setDefault")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    })
}

fn store_headers(draft: &Draft) -> String {
    let Some(Value::Object(map)) = draft.headers.as_ref() else {
        return "{}".to_string();
    };
    let clean: BTreeMap<String, String> = map
        .iter()
        .filter_map(|(name, value)| {
            let value = value.as_str()?.trim();
            let name = name.trim();
            // Header names and values travel into an HTTP request; an empty
            // name or a value carrying CR/LF would corrupt it.
            if name.is_empty() || value.contains('\n') || value.contains('\r') {
                return None;
            }
            Some((name.to_string(), value.to_string()))
        })
        .collect();
    serde_json::to_string(&clean).unwrap_or_else(|_| "{}".to_string())
}

fn headers_json(headers: &BTreeMap<String, String>) -> Value {
    Value::Object(
        headers
            .iter()
            .map(|(name, value)| (name.clone(), Value::String(value.clone())))
            .collect(),
    )
}

fn clear_default(db: &Database) -> Result<(), KnowledgeError> {
    db.conn().execute(
        "UPDATE embedding_models SET is_default = 0 WHERE is_default = 1",
        [],
    )?;
    Ok(())
}

fn create(db: &Database, secrets: &SecretStore, params: &Value) -> Result<Value, KnowledgeError> {
    let draft = read_draft(params)?;
    let id = uuid::Uuid::new_v4().to_string();
    let now = now_ms();
    let reference = draft
        .api_key
        .as_ref()
        .filter(|key| !key.trim().is_empty())
        .map(|_| secret_ref(&id));
    if let (Some(reference), Some(key)) = (reference.as_deref(), draft.api_key.as_ref()) {
        secrets.set(reference, key.trim())?;
    }
    let headers = store_headers(&draft);
    if draft.set_default {
        clear_default(db)?;
    }
    db.conn().execute(
        "INSERT INTO embedding_models
           (id, name, kind, provider_id, base_url, model, dimension, secret_ref,
            headers_json, repo_id, local_path, dtype, is_default, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)",
        params![
            id,
            draft.name,
            draft.kind,
            draft.provider_id,
            draft.base_url,
            draft.model,
            draft.dimension,
            reference,
            headers,
            draft.repo_id,
            draft.local_path,
            draft.dtype,
            if draft.set_default { 1i64 } else { 0 },
            now,
        ],
    )?;
    let row = get_model(db, &id)?
        .ok_or_else(|| KnowledgeError::internal("embedding model was not stored"))?;
    Ok(json!({ "model": to_wire(db, secrets, &row) }))
}

fn update(db: &Database, secrets: &SecretStore, params: &Value) -> Result<Value, KnowledgeError> {
    let id = require_str(params, "id")?.to_string();
    let Some(current) = get_model(db, &id)? else {
        return Err(KnowledgeError::not_found("embedding model not found"));
    };
    // An update replaces the descriptive fields. Omitted keys keep their stored
    // value; the merged object is then read through the same `create` rules so
    // there is one validator for both paths.
    let mut merged = json!({
        "kind": current.kind,
        "name": current.name,
        "providerId": current.provider_id,
        "baseUrl": current.base_url,
        "model": current.model,
        "dimension": current.dimension,
        "repoId": current.repo_id,
        "localPath": current.local_path,
        "dtype": current.dtype,
        "headers": headers_json(&current.headers),
        "setDefault": current.is_default,
    });
    for (key, value) in params.as_object().into_iter().flatten() {
        merged[key] = value.clone();
    }
    let draft = read_draft(&merged)?;
    let now = now_ms();
    let wants_default = draft.set_default;
    let reference = match draft.api_key.as_ref().filter(|key| !key.trim().is_empty()) {
        Some(key) => {
            let reference = secret_ref(&id);
            secrets.set(&reference, key.trim())?;
            Some(reference)
        }
        None => current.secret_ref.clone(),
    };
    if wants_default {
        clear_default(db)?;
    }
    db.conn().execute(
        "UPDATE embedding_models
            SET name = ?2, kind = ?3, provider_id = ?4, base_url = ?5, model = ?6,
                dimension = ?7, secret_ref = ?8, headers_json = ?9, repo_id = ?10,
                local_path = ?11, dtype = ?12, is_default = ?13, updated_at = ?14
          WHERE id = ?1",
        params![
            id,
            draft.name,
            draft.kind,
            draft.provider_id,
            draft.base_url,
            draft.model,
            draft.dimension,
            reference,
            store_headers(&draft),
            draft.repo_id,
            draft.local_path,
            draft.dtype,
            if wants_default { 1i64 } else { 0 },
            now,
        ],
    )?;
    // A model swap invalidates every vector embedded with the previous one. The
    // dtype counts too: fp32 and q8 weights do not produce the same space.
    if current.model != draft.model
        || current.local_path != draft.local_path
        || current.dtype != draft.dtype
    {
        db.conn().execute(
            "UPDATE knowledge_chunks SET embedding = NULL, embedding_dim = NULL
              WHERE library_id IN (SELECT id FROM knowledge_libraries WHERE embedding_model_id = ?1)",
            params![id],
        )?;
    }
    let row = get_model(db, &id)?
        .ok_or_else(|| KnowledgeError::internal("embedding model was not stored"))?;
    Ok(json!({ "model": to_wire(db, secrets, &row) }))
}

fn delete(db: &Database, secrets: &SecretStore, params: &Value) -> Result<Value, KnowledgeError> {
    let id = require_str(params, "id")?.to_string();
    let Some(row) = get_model(db, &id)? else {
        return Err(KnowledgeError::not_found("embedding model not found"));
    };
    let bound: i64 = db.conn().query_row(
        "SELECT COUNT(*) FROM knowledge_libraries WHERE embedding_model_id = ?1",
        params![id],
        |row| row.get(0),
    )?;
    if bound > 0 {
        return Err(KnowledgeError::invalid(format!(
            "this model is still used by {bound} knowledge libraries"
        )));
    }
    if let Some(reference) = row.secret_ref.as_deref() {
        let _ = secrets.delete(reference);
    }
    db.conn()
        .execute("DELETE FROM embedding_models WHERE id = ?1", params![id])?;
    Ok(json!({ "removed": true }))
}

/// Persist the width a probe or a prepared checkpoint reported. Search compares
/// vectors only within one width, so the settings row should show it before the
/// first index run.
fn record_dimension(db: &Database, params: &Value) -> Result<Value, KnowledgeError> {
    let id = require_str(params, "id")?.to_string();
    let dimension = match params.get("dimension").and_then(Value::as_i64) {
        Some(number) if (1..=32_768).contains(&number) => number,
        _ => {
            return Err(KnowledgeError::invalid(
                "dimension must be a positive integer",
            ))
        }
    };
    let updated = db.conn().execute(
        "UPDATE embedding_models SET dimension = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, dimension, now_ms()],
    )?;
    if updated == 0 {
        return Err(KnowledgeError::not_found("embedding model not found"));
    }
    Ok(json!({ "id": id, "dimension": dimension }))
}

fn set_default(db: &Database, params: &Value) -> Result<Value, KnowledgeError> {
    let id = require_str(params, "id")?.to_string();
    if get_model(db, &id)?.is_none() {
        return Err(KnowledgeError::not_found("embedding model not found"));
    }
    clear_default(db)?;
    db.conn().execute(
        "UPDATE embedding_models SET is_default = 1, updated_at = ?2 WHERE id = ?1",
        params![id, now_ms()],
    )?;
    Ok(json!({ "id": id }))
}

/// Resolve a cloud model row into the request shape `embed::embed_texts` takes.
/// A local row is refused here: only the desktop runtime can load weights, and
/// a fabricated HTTP config would fail obscurely later.
pub(crate) fn cloud_config(
    db: &Database,
    secrets: &SecretStore,
    row: &EmbeddingModelRow,
) -> Result<super::EmbeddingConfig, KnowledgeError> {
    if row.is_local() {
        return Err(local_model_error());
    }
    let (base_url, api_key, headers) = if let Some(provider_id) = row.provider_id.as_deref() {
        let provider = crate::providers::get_provider(db, secrets, provider_id)
            .map_err(|error| KnowledgeError::internal(error.to_string()))?
            .ok_or_else(|| KnowledgeError::not_found("embedding provider not found"))?;
        let base_url = provider
            .base_url
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| KnowledgeError::invalid("embedding provider needs a base URL"))?
            .to_string();
        let key = crate::providers::get_secret_for_provider(db, secrets, provider_id)
            .map_err(|error| KnowledgeError::internal(error.to_string()))?;
        (
            base_url,
            key,
            provider
                .headers
                .unwrap_or_default()
                .into_iter()
                .collect::<Vec<_>>(),
        )
    } else {
        let base_url = row
            .base_url
            .clone()
            .ok_or_else(|| KnowledgeError::invalid("embedding model needs a base URL"))?;
        let key = row
            .secret_ref
            .as_deref()
            .and_then(|reference| secrets.get(reference).ok().flatten());
        (
            base_url,
            key,
            row.headers
                .iter()
                .map(|(name, value)| (name.clone(), value.clone()))
                .collect::<Vec<_>>(),
        )
    };
    Ok(super::EmbeddingConfig {
        provider_id: row.id.clone(),
        model: row.model.clone(),
        base_url,
        api_key,
        headers,
    })
}

pub(crate) fn local_model_error() -> KnowledgeError {
    KnowledgeError {
        code: 1002,
        kind: LOCAL_MODEL_ERROR_KIND,
        message: "this library uses a local embedding model; the desktop runtime must embed it"
            .to_string(),
    }
}

/// One real request against the endpoint. A saved row is not proof the key,
/// URL and model id agree, so settings probes before telling the user it works.
async fn probe(config: super::EmbeddingConfig) -> Result<Value, KnowledgeError> {
    let started = std::time::Instant::now();
    let vectors = super::embed::embed_texts(&config, &["probe".to_string()])
        .await
        .map_err(|error| KnowledgeError::invalid(error.to_string()))?;
    let dimension = vectors.first().map(Vec::len).unwrap_or(0);
    Ok(json!({
        "ok": true,
        "dimension": dimension,
        "latencyMs": started.elapsed().as_millis() as i64,
    }))
}

pub(crate) async fn handle(
    state: Arc<Mutex<AppState>>,
    method: &str,
    params: &Value,
) -> Result<Value, KnowledgeError> {
    match method {
        "embeddingModels.list" => {
            let st = state.lock().await;
            list(&st.db, &st.secrets)
        }
        "embeddingModels.create" => {
            let st = state.lock().await;
            create(&st.db, &st.secrets, params)
        }
        "embeddingModels.update" => {
            let st = state.lock().await;
            update(&st.db, &st.secrets, params)
        }
        "embeddingModels.delete" => {
            let st = state.lock().await;
            delete(&st.db, &st.secrets, params)
        }
        "embeddingModels.setDefault" => {
            let st = state.lock().await;
            set_default(&st.db, params)
        }
        "embeddingModels.recordDimension" => {
            let st = state.lock().await;
            record_dimension(&st.db, params)
        }
        "embeddingModels.probe" => {
            let id = require_str(params, "id")?.to_string();
            let config = {
                let st = state.lock().await;
                let row = get_model(&st.db, &id)?
                    .ok_or_else(|| KnowledgeError::not_found("embedding model not found"))?;
                cloud_config(&st.db, &st.secrets, &row)?
            };
            probe(config).await
        }
        other => Err(KnowledgeError {
            code: 1003,
            kind: "METHOD_NOT_FOUND",
            message: format!("unknown embedding model method: {other}"),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    fn fixture() -> (tempfile::TempDir, Database, SecretStore) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("embedding.sqlite")).unwrap();
        let secrets = SecretStore::open(dir.path()).unwrap();
        (dir, db, secrets)
    }

    fn create_cloud(db: &Database, secrets: &SecretStore, set_default: bool) -> String {
        let params = json!({
            "kind": "cloud",
            "name": "openai",
            "baseUrl": "https://api.openai.com/v1/",
            "model": "text-embedding-3-small",
            "apiKey": "sk-test",
            "setDefault": set_default,
        });
        let value = create(db, secrets, &params).unwrap();
        value["model"]["id"].as_str().unwrap().to_string()
    }

    #[test]
    fn a_standalone_cloud_row_stores_its_key_and_trims_the_url() {
        let (_dir, db, secrets) = fixture();
        let id = create_cloud(&db, &secrets, false);
        let row = get_model(&db, &id).unwrap().unwrap();
        assert_eq!(row.base_url.as_deref(), Some("https://api.openai.com/v1"));
        assert!(secrets.get(&secret_ref(&id)).unwrap().is_some());
        let config = cloud_config(&db, &secrets, &row).unwrap();
        assert_eq!(config.model, "text-embedding-3-small");
        assert_eq!(config.api_key.as_deref(), Some("sk-test"));
    }

    #[test]
    fn a_base_url_with_a_non_http_scheme_is_refused() {
        let (_dir, db, secrets) = fixture();
        let params = json!({
            "kind": "cloud",
            "name": "bad",
            "baseUrl": "file:///etc/passwd",
            "model": "m",
        });
        assert!(create(&db, &secrets, &params).is_err());
    }

    #[test]
    fn a_local_row_resolves_but_is_refused_by_the_http_path() {
        let (_dir, db, secrets) = fixture();
        let params = json!({
            "kind": "local",
            "name": "bge",
            "repoId": "Xenova/bge-small-zh-v1.5",
        });
        let value = create(&db, &secrets, &params).unwrap();
        let id = value["model"]["id"].as_str().unwrap().to_string();
        let row = get_model(&db, &id).unwrap().unwrap();
        assert!(row.is_local());
        let error = cloud_config(&db, &secrets, &row).err().unwrap();
        assert_eq!(error.kind, LOCAL_MODEL_ERROR_KIND);
    }

    #[test]
    fn only_one_row_is_default() {
        let (_dir, db, secrets) = fixture();
        let first = create_cloud(&db, &secrets, true);
        let second = create_cloud(&db, &secrets, true);
        let rows = list(&db, &secrets).unwrap();
        let models = rows["models"].as_array().unwrap();
        let defaults: Vec<&str> = models
            .iter()
            .filter(|model| model["isDefault"].as_bool().unwrap_or(false))
            .map(|model| model["id"].as_str().unwrap())
            .collect();
        assert_eq!(defaults, vec![second.as_str()]);
        set_default(&db, &json!({ "id": first })).unwrap();
        let defaults: Vec<String> = list(&db, &secrets).unwrap()["models"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|model| model["isDefault"].as_bool().unwrap_or(false))
            .map(|model| model["id"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(defaults, vec![first]);
    }

    #[test]
    fn a_model_swap_clears_the_vectors_embedded_with_the_old_model() {
        let (_dir, db, secrets) = fixture();
        let id = create_cloud(&db, &secrets, false);
        db.conn()
            .execute(
                "INSERT INTO knowledge_libraries (id, name, embedding_model_id, semantic_enabled, created_at, updated_at)
                 VALUES ('lib', 'L', ?1, 1, 1, 1)",
                params![id],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO knowledge_documents
                   (id, library_id, title, status, content_hash, created_at, updated_at)
                 VALUES ('doc', 'lib', 'Doc', 'ready', 'hash', 1, 1)",
                [],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO knowledge_chunks
                   (library_id, document_id, ordinal, text, char_count, embedding, embedding_dim)
                 VALUES ('lib', 'doc', 0, 'hello', 5, X'0000', 2)",
                [],
            )
            .unwrap();
        update(
            &db,
            &secrets,
            &json!({ "id": id, "model": "text-embedding-3-large" }),
        )
        .unwrap();
        let remaining: i64 = db
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM knowledge_chunks WHERE embedding IS NOT NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(remaining, 0);
    }

    #[test]
    fn a_dtype_swap_also_clears_the_vectors_it_would_invalidate() {
        let (_dir, db, secrets) = fixture();
        let params = json!({
            "kind": "local",
            "name": "bge",
            "repoId": "Xenova/bge-small-zh-v1.5",
            "dtype": "fp32",
        });
        let value = create(&db, &secrets, &params).unwrap();
        let id = value["model"]["id"].as_str().unwrap().to_string();
        db.conn()
            .execute(
                "INSERT INTO knowledge_libraries (id, name, embedding_model_id, semantic_enabled, created_at, updated_at)
                 VALUES ('lib', 'L', ?1, 1, 1, 1)",
                params![id],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO knowledge_documents
                   (id, library_id, title, status, content_hash, created_at, updated_at)
                 VALUES ('doc', 'lib', 'Doc', 'ready', 'hash', 1, 1)",
                [],
            )
            .unwrap();
        db.conn()
            .execute(
                "INSERT INTO knowledge_chunks
                   (library_id, document_id, ordinal, text, char_count, embedding, embedding_dim)
                 VALUES ('lib', 'doc', 0, 'hello', 5, X'0000', 2)",
                [],
            )
            .unwrap();
        update(&db, &secrets, &json!({ "id": id, "dtype": "q8" })).unwrap();
        let remaining: i64 = db
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM knowledge_chunks WHERE embedding IS NOT NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(remaining, 0);
    }

    #[test]
    fn a_bound_model_cannot_be_deleted() {
        let (_dir, db, secrets) = fixture();
        let id = create_cloud(&db, &secrets, false);
        db.conn()
            .execute(
                "INSERT INTO knowledge_libraries (id, name, embedding_model_id, semantic_enabled, created_at, updated_at)
                 VALUES ('lib', 'L', ?1, 1, 1, 1)",
                params![id],
            )
            .unwrap();
        assert!(delete(&db, &secrets, &json!({ "id": id })).is_err());
    }

    #[test]
    fn a_recorded_dimension_is_visible_on_the_wire_record() {
        let (_dir, db, secrets) = fixture();
        let id = create_cloud(&db, &secrets, false);
        record_dimension(&db, &json!({ "id": id, "dimension": 512 })).unwrap();
        let row = get_model(&db, &id).unwrap().unwrap();
        assert_eq!(row.dimension, Some(512));
    }
}
