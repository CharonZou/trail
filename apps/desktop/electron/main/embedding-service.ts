/**
 * Desktop embedding runtime.
 *
 * Cloud models are embedded by host-core (it owns the provider HTTP stack and
 * proxy policy). Local checkpoints have to run in this process group, so this
 * service owns the ONNX worker: a single worker thread reused across calls,
 * one pipeline per checkpoint, and progress relayed while weights download.
 */
import { Worker } from "node:worker_threads";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { EmbeddingModelProgress } from "@trail/shared";

export type LocalModelRef = {
  id: string;
  repoId: string | null;
  localPath: string | null;
  dtype: string | null;
};

type Pending = {
  resolve: (value: { vectors: number[][]; dimension: number | null }) => void;
  reject: (error: Error) => void;
};

/**
 * Rollup emits the worker next to `out/main/` but may hoist the module that
 * references it into `out/main/chunks/`, so both relative locations are tried
 * instead of assuming one. `existsSync` keeps the choice explicit rather than
 * relying on a `Worker` constructor failure message.
 */
function workerEntryUrl(): URL {
  const candidates = ["./embedding-worker.js", "../embedding-worker.js"];
  for (const candidate of candidates) {
    const url = new URL(candidate, import.meta.url);
    if (existsSync(fileURLToPath(url))) return url;
  }
  return new URL(candidates[0], import.meta.url);
}

export class EmbeddingService {
  private worker: Worker | null = null;
  private sequence = 0;
  private pending = new Map<number, Pending>();
  private disposed = false;

  constructor(
    private readonly cacheDir: string,
    private readonly onProgress: (progress: EmbeddingModelProgress) => void,
  ) {}

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (this.disposed) throw new Error("embedding runtime is shut down");
    const worker = new Worker(workerEntryUrl());
    worker.on("message", (message: Record<string, unknown>) => {
      const id = typeof message.id === "number" ? message.id : null;
      if (message.type === "progress") {
        this.reportProgress(message);
        return;
      }
      if (id === null) return;
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      if (message.type === "error") {
        entry.reject(new Error(String(message.message ?? "embedding failed")));
        return;
      }
      entry.resolve({
        vectors: Array.isArray(message.vectors) ? (message.vectors as number[][]) : [],
        dimension:
          typeof message.dimension === "number" ? message.dimension : null,
      });
    });
    worker.on("error", (error) => {
      this.failAll(error instanceof Error ? error : new Error(String(error)));
    });
    worker.on("exit", (code) => {
      if (code !== 0 && !this.disposed) {
        this.failAll(new Error(`embedding worker exited with code ${code}`));
      }
      this.worker = null;
    });
    this.worker = worker;
    return worker;
  }

  private failAll(error: Error): void {
    for (const entry of this.pending.values()) entry.reject(error);
    this.pending.clear();
    this.worker?.terminate().catch(() => undefined);
    this.worker = null;
  }

  private reportProgress(message: Record<string, unknown>): void {
    const event = message.event as
      | { status?: string; progress?: number; file?: string }
      | undefined;
    if (!event) return;
    const status = event.status ?? "";
    const file = event.file ?? "";
    if (status === "initiate" || status === "download") {
      this.onProgress({
        modelId: String(message.modelId ?? ""),
        stage: "resolving",
        file,
      });
      return;
    }
    if (status === "progress" || status === "done") {
      this.onProgress({
        modelId: String(message.modelId ?? ""),
        stage: "downloading",
        file,
        progress:
          typeof event.progress === "number"
            ? Math.min(1, Math.max(0, event.progress))
            : undefined,
      });
    }
  }

  private send(
    payload: Record<string, unknown>,
    modelId: string,
  ): Promise<{ vectors: number[][]; dimension: number | null }> {
    const worker = this.ensureWorker();
    const id = (this.sequence += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id, modelId });
    });
  }

  async prepare(model: LocalModelRef): Promise<{ dimension: number | null }> {
    this.onProgress({ modelId: model.id, stage: "resolving" });
    try {
      const result = await this.send(
        {
          type: "prepare",
          repoId: model.repoId,
          localPath: model.localPath,
          dtype: model.dtype ?? "fp32",
          cacheDir: this.cacheDir,
        },
        model.id,
      );
      this.onProgress({ modelId: model.id, stage: "ready" });
      return { dimension: result.dimension };
    } catch (error) {
      this.onProgress({
        modelId: model.id,
        stage: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  async embed(
    model: LocalModelRef,
    texts: string[],
    options: { queryPrefix?: string } = {},
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    const result = await this.send(
      {
        type: "embed",
        repoId: model.repoId,
        localPath: model.localPath,
        dtype: model.dtype ?? "fp32",
        texts,
        queryPrefix: options.queryPrefix,
        cacheDir: this.cacheDir,
      },
      model.id,
    );
    return result.vectors;
  }

  dispose(): void {
    this.disposed = true;
    this.failAll(new Error("embedding runtime is shut down"));
  }
}
