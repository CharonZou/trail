# ADR 0339: Vector models as first-class settings, local ONNX inference in the desktop

## Status

Accepted (schema v31).

## Context

ADR 0338 introduced knowledge libraries whose semantic search copied a
`provider_id` + `model` pair into every library. That pair assumed the
embedding endpoint was an AI service already configured for chat, and host-core
called it over HTTP. Two limits followed:

- A vector model could not exist without a chat provider, so a user who only
  wanted local embeddings had nothing to configure.
- There was no way to run a checkpoint on the machine. host-core is a Rust
  process with SQLite and HTTP; it has no ONNX runtime and must not gain one.

The reference product (EvoFlow) treats embedding models as their own settings
surface: cloud API keys, and locally installed sentence-transformers
checkpoints with a preset list, a custom Hugging Face id, or a local directory.

## Decision

1. **`embedding_models` is a settings table (schema v31).** A row is `cloud` or
   `local`. Cloud rows either reuse a configured provider or carry their own
   base URL plus a secret stored under `embedding_model:<id>`. Local rows name
   a repository (`repoId`) or directory (`localPath`) and a precision (`dtype`).
2. **Libraries bind a row.** `knowledge_libraries.embedding_model_id` is
   authoritative for new libraries; the legacy `embedding_provider_id` +
   `embedding_model` pair stays readable and keeps working.
3. **Cloud embedding stays in host-core.** It already owns the provider HTTP
   stack, proxy policy and vector storage; nothing moves.
4. **Local embedding runs in Electron Main.** A worker thread loads
   `@huggingface/transformers` backed by `onnxruntime-node`, caches one pipeline
   per checkpoint under `<userData>/embedding-models`, chooses CLS pooling for
   BGE/text2vec and mean pooling otherwise, normalizes vectors, and applies the
   query prefix only on the query side.
5. **Indexing/search for local libraries is orchestrated by Electron.** host-core
   exposes the primitives (`knowledge.pendingChunks`,
   `knowledge.storeChunkEmbeddings`, and `knowledge.search` accepting
   `queryVector`); Electron reads a batch, embeds it, writes vectors back, and
   embeds the query before ranking. host-core refuses a local model with
   `LOCAL_EMBEDDING_MODEL` rather than inventing an HTTP config.
6. **Dimension coherence is enforced.** One batch of vectors must share a width;
   the width is recorded on the model row. Changing a model's `model` or
   `localPath` clears that model's stored vectors, because old and new vectors
   are not comparable.

## Consequences

- Two new dependencies (`@huggingface/transformers`, `onnxruntime-node`) need
  their native binaries unpacked from the asar archive, so the installer grows;
  `embedding-worker` must stay a separate build entry so a worker thread can
  load it without the whole Main bundle.
- A local checkpoint downloads its weights on first use; progress must be
  visible and a failed download must be retryable.
- Indexing diverges by model kind: host-core embeds cloud libraries, the
  desktop embeds local ones. Both share storage and ranking, so the caller
  (`knowledge-ipc`) owns the routing.
- Existing libraries keep their provider/model pair; only new libraries see the
  vector-model choice.
- Deleting a model a library still binds is refused instead of leaving a
  dangling reference.
