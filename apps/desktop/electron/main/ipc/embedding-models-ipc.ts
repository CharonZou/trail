/**
 * Vector model settings IPC, plus the desktop-side routing that local
 * checkpoints need.
 *
 * Cloud models are embedded by host-core, which owns the provider HTTP stack.
 * A local checkpoint cannot run there, so indexing a local library is driven
 * from here: read a batch of pending chunks, embed it in the ONNX worker, write
 * the vectors back. Search mirrors that: embed the query locally, then let
 * host-core rank it against the stored vectors.
 */
import { dialog, type BrowserWindow } from "electron";
import {
  IPC,
  queryPrefixFor,
  type EmbeddingModel,
  type EmbeddingModelInput,
  type EmbeddingModelListResult,
  type EmbeddingModelProgress,
  type EmbeddingProbeResult,
  type KnowledgeLibrary,
  type KnowledgeSearchInput,
} from "@trail/shared";
import type { HostProcess } from "../host-process";
import { EmbeddingService, type LocalModelRef } from "../embedding-service";
import type { IpcRegistrar } from "./types";

export type EmbeddingModelsIpcDependencies = {
  registrar: IpcRegistrar;
  getHost: () => HostProcess | null;
  getMainWindow: () => BrowserWindow | null;
  service: EmbeddingService;
};

type LibraryList = { libraries: KnowledgeLibrary[] };

function requireHost(getHost: () => HostProcess | null): HostProcess {
  const host = getHost();
  if (!host) throw new Error("host unavailable");
  return host;
}

function requireId(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("id required");
  return value.trim();
}

function asLocal(model: EmbeddingModel): LocalModelRef {
  return {
    id: model.id,
    repoId: model.repoId,
    localPath: model.localPath,
    dtype: model.dtype,
  };
}

async function getLibrary(
  host: HostProcess,
  libraryId: string,
): Promise<KnowledgeLibrary | null> {
  const result = (await host.call("knowledge.listLibraries")) as LibraryList;
  return result.libraries.find((library) => library.id === libraryId) ?? null;
}

async function getModel(
  host: HostProcess,
  modelId: string,
): Promise<EmbeddingModel | null> {
  const result = (await host.call("embeddingModels.list")) as EmbeddingModelListResult;
  return result.models.find((model) => model.id === modelId) ?? null;
}

/**
 * Resolve the library's bound model. `null` means "host-core can handle it"
 * (no model, semantic off, or a cloud row).
 */
async function localModelForLibrary(
  host: HostProcess,
  libraryId: string | undefined,
): Promise<{ local: LocalModelRef; model: EmbeddingModel } | null> {
  if (!libraryId) return null;
  const library = await getLibrary(host, libraryId);
  if (!library?.semanticEnabled || !library.embeddingModelId) return null;
  const model = await getModel(host, library.embeddingModelId);
  if (!model || model.kind !== "local") return null;
  return { local: asLocal(model), model };
}

export class KnowledgeEmbeddingOps {
  constructor(
    private readonly getHost: () => HostProcess | null,
    private readonly service: EmbeddingService,
  ) {}

  async indexLibrary(libraryId: string): Promise<unknown> {
    const host = requireHost(this.getHost);
    const bound = await localModelForLibrary(host, libraryId);
    if (!bound) {
      return host.call("knowledge.indexLibrary", { libraryId });
    }
    const batchSize = 16;
    // A local checkpoint is embedded here; the batch loop stops when a read
    // returns nothing or a write stores nothing, so a stalled row cannot spin
    // forever.
    let embedded = 0;
    for (let round = 0; round < 2_000; round += 1) {
      const pending = (await host.call("knowledge.pendingChunks", {
        libraryId,
        limit: batchSize,
      })) as { chunks: Array<{ chunkId: number; text: string }> };
      if (pending.chunks.length === 0) break;
      const vectors = await this.service.embed(
        bound.local,
        pending.chunks.map((chunk) => chunk.text),
      );
      const stored = (await host.call("knowledge.storeChunkEmbeddings", {
        libraryId,
        vectors: pending.chunks.map((chunk, index) => ({
          chunkId: chunk.chunkId,
          vector: vectors[index] ?? [],
        })),
      })) as { stored?: number };
      if (!stored.stored) break;
      embedded += stored.stored;
    }
    const library = await getLibrary(host, libraryId);
    return {
      embedded,
      remaining: library?.vectorPendingDocumentCount ?? 0,
      providerId: bound.local.id,
      model: bound.model.repoId ?? bound.model.localPath ?? bound.model.model,
    };
  }

  async search(input: KnowledgeSearchInput): Promise<unknown> {
    const host = requireHost(this.getHost);
    const bound = await localModelForLibrary(host, input.libraryId);
    if (!bound) return host.call("knowledge.search", input);
    const [queryVector] = await this.service.embed(bound.local, [input.query], {
      queryPrefix: queryPrefixFor(bound.model.repoId),
    });
    return host.call("knowledge.search", { ...input, queryVector });
  }
}

export function registerEmbeddingModelsIpc({
  registrar,
  getHost,
  getMainWindow,
  service,
}: EmbeddingModelsIpcDependencies): KnowledgeEmbeddingOps {
  registrar.handle(IPC.invoke.embeddingModelsList, async () =>
    requireHost(getHost).call("embeddingModels.list"),
  );

  registrar.handle(
    IPC.invoke.embeddingModelsCreate,
    async (input: unknown) => {
      if (!input || typeof input !== "object") throw new Error("model input required");
      return requireHost(getHost).call(
        "embeddingModels.create",
        input as EmbeddingModelInput,
      );
    },
  );

  registrar.handle(
    IPC.invoke.embeddingModelsUpdate,
    async (input: unknown) => {
      if (!input || typeof input !== "object") throw new Error("model input required");
      return requireHost(getHost).call("embeddingModels.update", input);
    },
  );

  registrar.handle(IPC.invoke.embeddingModelsDelete, async (id: unknown) =>
    requireHost(getHost).call("embeddingModels.delete", { id: requireId(id) }),
  );

  registrar.handle(IPC.invoke.embeddingModelsSetDefault, async (id: unknown) =>
    requireHost(getHost).call("embeddingModels.setDefault", { id: requireId(id) }),
  );

  registrar.handle(
    IPC.invoke.embeddingModelsPrepare,
    async (input: unknown): Promise<EmbeddingProbeResult> => {
      const id = requireId(
        (input as { id?: unknown } | null | undefined)?.id,
      );
      const host = requireHost(getHost);
      const model = await getModel(host, id);
      if (!model) throw new Error("embedding model not found");
      if (model.kind === "cloud") {
        const result = (await host.call("embeddingModels.probe", { id })) as EmbeddingProbeResult;
        // A probe answers with the real width; store it so the settings row and
        // the first index run agree without waiting for a chunk write.
        if (result.dimension) {
          await host.call("embeddingModels.recordDimension", {
            id,
            dimension: result.dimension,
          });
        }
        return result;
      }
      const started = Date.now();
      const { dimension } = await service.prepare(asLocal(model));
      if (dimension) {
        await host.call("embeddingModels.recordDimension", { id, dimension });
      }
      return {
        ok: true,
        dimension: dimension ?? undefined,
        latencyMs: Date.now() - started,
      };
    },
  );

  registrar.handle(IPC.invoke.embeddingModelsProbe, async (id: unknown) => {
    const host = requireHost(getHost);
    const model = await getModel(host, requireId(id));
    if (!model) throw new Error("embedding model not found");
    if (model.kind === "cloud") {
      const result = (await host.call("embeddingModels.probe", {
        id: model.id,
      })) as EmbeddingProbeResult;
      if (result.dimension) {
        await host.call("embeddingModels.recordDimension", {
          id: model.id,
          dimension: result.dimension,
        });
      }
      return result;
    }
    const started = Date.now();
    const vectors = await service.embed(asLocal(model), ["probe"]);
    const dimension = vectors[0]?.length ?? null;
    if (dimension) {
      await host.call("embeddingModels.recordDimension", {
        id: model.id,
        dimension,
      });
    }
    return {
      ok: true,
      dimension: dimension ?? undefined,
      latencyMs: Date.now() - started,
    } satisfies EmbeddingProbeResult;
  });

  registrar.handle(IPC.invoke.embeddingModelsPickDirectory, async () => {
    const options: Electron.OpenDialogOptions = {
      title: "Select a local embedding model directory",
      properties: ["openDirectory"],
    };
    const window = getMainWindow();
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  return new KnowledgeEmbeddingOps(getHost, service);
}

export type { EmbeddingModelProgress };
