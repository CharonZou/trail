import { IPC } from "@trail/shared";
import type { HostProcess } from "../host-process";
import type { IpcRegistrar } from "./types";

export type AssetIpcDependencies = {
  registrar: IpcRegistrar;
  getHost: () => HostProcess | null;
};

function requireHost(getHost: () => HostProcess | null): HostProcess {
  const host = getHost();
  if (!host) throw new Error("host unavailable");
  return host;
}

/**
 * The renderer may narrow a list to the selected project root; global records
 * keep an empty project path. The host validates every filter again.
 */
function readProjectPath(input: unknown): { projectPath?: string } {
  if (!input || typeof input !== "object") return {};
  const path = (input as { projectPath?: unknown }).projectPath;
  return typeof path === "string" && path.trim()
    ? { projectPath: path.trim() }
    : {};
}

/**
 * Read-only renderer surface over the asset center domain. Stage A keeps
 * create/update/delete off the renderer bridge; these handlers forward only
 * the five list RPCs to host-core, which owns the tables.
 */
export function registerAssetIpc({ registrar, getHost }: AssetIpcDependencies): void {
  registrar.handle(IPC.invoke.assetListProfiles, async (input: unknown) =>
    requireHost(getHost).call("assets.listProfiles", readProjectPath(input)),
  );

  registrar.handle(IPC.invoke.assetListAffects, async (input: unknown) =>
    requireHost(getHost).call("assets.listAffects", readProjectPath(input)),
  );

  registrar.handle(IPC.invoke.assetListExperiences, async (input: unknown) =>
    requireHost(getHost).call("assets.listExperiences", readProjectPath(input)),
  );

  registrar.handle(IPC.invoke.assetListJournals, async (input: unknown) =>
    requireHost(getHost).call("assets.listJournals", readProjectPath(input)),
  );

  registrar.handle(IPC.invoke.assetListBenchmarks, async (input: unknown) =>
    requireHost(getHost).call("assets.listBenchmarks", readProjectPath(input)),
  );
}
