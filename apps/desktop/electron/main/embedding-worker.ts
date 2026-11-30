/**
 * ONNX embedding worker.
 *
 * Runs in a `worker_threads` thread so a checkpoint load or a batch of
 * embeddings never blocks Electron's main loop. Files are cached under
 * `cacheDir` (the desktop userData directory), and the pipeline instance is
 * reused across batches for the same checkpoint.
 *
 * BGE checkpoints are trained with CLS pooling; MiniLM/E5/paraphrase use mean
 * pooling. Using the wrong one silently degrades recall, so pooling is chosen
 * from the checkpoint id rather than a single global setting.
 */
import { parentPort } from "node:worker_threads";
import {
  env,
  pipeline,
  type FeatureExtractionPipeline,
} from "@huggingface/transformers";
import { poolingForEmbeddingModel } from "@trail/shared";

type EmbedRequest = {
  type: "embed";
  id: number;
  modelId: string;
  repoId: string | null;
  localPath: string | null;
  dtype: string;
  texts: string[];
  queryPrefix?: string;
  cacheDir: string;
};

type PrepareRequest = {
  type: "prepare";
  id: number;
  modelId: string;
  repoId: string | null;
  localPath: string | null;
  dtype: string;
  cacheDir: string;
};

type Request = EmbedRequest | PrepareRequest;

const pipelines = new Map<string, FeatureExtractionPipeline>();

function poolingFor(request: Request): "cls" | "mean" {
  return poolingForEmbeddingModel(request.repoId, request.localPath);
}

function keyOf(request: Request): string {
  return `${request.repoId ?? ""}|${request.localPath ?? ""}|${request.dtype}`;
}

async function load(request: Request): Promise<FeatureExtractionPipeline> {
  const cached = pipelines.get(keyOf(request));
  if (cached) return cached;
  // `env` is module-global; a single worker only ever serves one cache
  // directory, so assigning it per load is safe and keeps the path honest.
  env.cacheDir = request.cacheDir;
  env.allowLocalModels = true;
  env.allowRemoteModels = true;
  const model = request.localPath || request.repoId;
  if (!model) throw new Error("local embedding model has no repository or path");
  const extractor = await pipeline("feature-extraction", model, {
    dtype: request.dtype as "fp32" | "fp16" | "q8",
    progress_callback: (event: unknown) => {
      parentPort?.postMessage({
        type: "progress",
        id: request.id,
        modelId: request.modelId,
        event,
      });
    },
  });
  pipelines.set(keyOf(request), extractor);
  return extractor;
}

async function handle(request: Request): Promise<void> {
  if (!parentPort) return;
  try {
    const extractor = await load(request);
    if (request.type === "prepare") {
      // One short warm-up run proves the weights load and reports the width.
      const output = await extractor(["probe"], {
        pooling: poolingFor(request),
        normalize: true,
      });
      const dimension = output.dims.at(-1) ?? null;
      parentPort.postMessage({ type: "result", id: request.id, dimension });
      return;
    }
    const texts = request.queryPrefix
      ? request.texts.map((text) => `${request.queryPrefix}${text}`)
      : request.texts;
    const output = await extractor(texts, {
      pooling: poolingFor(request),
      normalize: true,
    });
    parentPort.postMessage({
      type: "result",
      id: request.id,
      vectors: output.tolist(),
      dimension: output.dims.at(-1) ?? null,
    });
  } catch (error) {
    parentPort.postMessage({
      type: "error",
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/*
  One request at a time. `handle` awaits the pipeline, and two interleaved
  prepare/embed calls would otherwise share a checkpoint mid-load: the second
  would start a competing download or run text through a half-built pipeline.
*/
let queue: Promise<void> = Promise.resolve();

parentPort?.on("message", (request: Request) => {
  queue = queue.then(() => handle(request)).catch(() => undefined);
});
