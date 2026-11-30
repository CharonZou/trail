/**
 * Vector model wire types (schema v31).
 *
 * A model is either `cloud` (an OpenAI-compatible `/embeddings` endpoint, with
 * its own base URL and key, or a configured provider plus a model id) or
 * `local` (a sentence-transformers checkpoint the desktop runtime loads
 * through ONNX via `@huggingface/transformers`).
 */

export type EmbeddingModelKind = "cloud" | "local";

export type EmbeddingModel = {
  id: string;
  name: string;
  kind: EmbeddingModelKind;
  providerId: string | null;
  baseUrl: string | null;
  model: string;
  /** Vector width, known once the endpoint answered or the checkpoint loaded. */
  dimension: number | null;
  repoId: string | null;
  localPath: string | null;
  dtype: string | null;
  /** A standalone cloud row stored its own key. */
  hasSecret: boolean;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
};

export type EmbeddingModelListResult = {
  models: EmbeddingModel[];
};

export type EmbeddingModelInput = {
  name?: string;
  kind: EmbeddingModelKind;
  providerId?: string | null;
  baseUrl?: string | null;
  model: string;
  dimension?: number | null;
  /** Only sent on create/update; the host stores it and never returns it. */
  apiKey?: string | null;
  headers?: Record<string, string> | null;
  repoId?: string | null;
  localPath?: string | null;
  dtype?: string | null;
  setDefault?: boolean;
};

export type EmbeddingModelUpdateInput = EmbeddingModelInput & { id: string };

/** Stages of a local checkpoint download/load, streamed while it runs. */
export type EmbeddingModelStage =
  | "resolving"
  | "downloading"
  | "loading"
  | "ready"
  | "failed";

export type EmbeddingModelProgress = {
  modelId: string;
  stage: EmbeddingModelStage;
  /** 0..1 when the runtime can measure it. */
  progress?: number;
  file?: string;
  message?: string;
};

export type EmbeddingProbeResult = {
  ok: boolean;
  dimension?: number;
  latencyMs?: number;
  message?: string;
};

/**
 * One-click local checkpoints. `repoId` is a Hugging Face repository with an
 * ONNX export; the desktop runtime downloads the weights on first use.
 * `sizeLabel` is an approximate download size, shown to set expectations.
 */
export type LocalEmbeddingPreset = {
  repoId: string;
  label: string;
  language: "zh" | "en" | "multilingual";
  sizeLabel: string;
  dimension: number;
  recommended?: boolean;
};

export const LOCAL_EMBEDDING_PRESETS: readonly LocalEmbeddingPreset[] = [
  {
    repoId: "Xenova/bge-small-zh-v1.5",
    label: "bge-small-zh",
    language: "zh",
    sizeLabel: "约 95MB",
    dimension: 512,
    recommended: true,
  },
  {
    repoId: "Xenova/bge-base-zh-v1.5",
    label: "bge-base-zh",
    language: "zh",
    sizeLabel: "约 400MB",
    dimension: 768,
  },
  {
    repoId: "Xenova/bge-large-zh-v1.5",
    label: "bge-large-zh",
    language: "zh",
    sizeLabel: "约 1.2GB",
    dimension: 1024,
  },
  {
    repoId: "Xenova/text2vec-base-chinese",
    label: "text2vec-base-chinese",
    language: "zh",
    sizeLabel: "约 400MB",
    dimension: 768,
  },
  {
    repoId: "Xenova/bge-small-en-v1.5",
    label: "bge-small-en",
    language: "en",
    sizeLabel: "约 95MB",
    dimension: 384,
  },
  {
    repoId: "Xenova/bge-base-en-v1.5",
    label: "bge-base-en",
    language: "en",
    sizeLabel: "约 400MB",
    dimension: 768,
  },
  {
    repoId: "Xenova/all-MiniLM-L6-v2",
    label: "all-MiniLM-L6",
    language: "en",
    sizeLabel: "约 90MB",
    dimension: 384,
  },
  {
    repoId: "Xenova/multilingual-e5-small",
    label: "multilingual-e5-small",
    language: "multilingual",
    sizeLabel: "约 470MB",
    dimension: 384,
  },
  {
    repoId: "Xenova/multilingual-e5-base",
    label: "multilingual-e5-base",
    language: "multilingual",
    sizeLabel: "约 1.1GB",
    dimension: 768,
  },
  {
    repoId: "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
    label: "paraphrase-multilingual-MiniLM",
    language: "multilingual",
    sizeLabel: "约 470MB",
    dimension: 384,
  },
];

/**
 * BGE and E5 checkpoints are trained with an instruction prefix on the query
 * side. Applying it only to queries keeps passages symmetric.
 */
export function queryPrefixFor(repoId: string | null | undefined): string {
  const lower = (repoId ?? "").toLowerCase();
  if (lower.includes("bge-") && lower.includes("-zh")) {
    return "为这个句子生成表示以用于检索相关文章：";
  }
  if (lower.includes("bge-") && lower.includes("-en")) {
    return "Represent this sentence for searching relevant passages: ";
  }
  if (lower.includes("e5-")) {
    return "query: ";
  }
  return "";
}

/**
 * Sequence pooling. BGE and text2vec were trained on the CLS token; MiniLM,
 * E5 and paraphrase checkpoints expect the mean of token embeddings. Using the
 * wrong one silently degrades recall, so it is derived from the checkpoint id
 * rather than exposed as a setting.
 */
export type EmbeddingPooling = "cls" | "mean";

export function poolingForEmbeddingModel(
  repoId: string | null | undefined,
  localPath?: string | null,
): EmbeddingPooling {
  const name = `${repoId ?? ""} ${localPath ?? ""}`.toLowerCase();
  if (name.includes("bge-") || name.includes("text2vec")) return "cls";
  return "mean";
}
