import { IPC, type OrchestrationMethod, type OrchestrationRequest } from "@trail/shared";
import type { HostProcess } from "../host-process";
import type { IpcRegistrar } from "./types";

export const ORCHESTRATION_RENDERER_METHODS: readonly OrchestrationMethod[] = [
  "orchestration.listRoles",
  "orchestration.createRole",
  "orchestration.updateRole",
  "orchestration.deleteRole",
  "orchestration.listDepartments",
  "orchestration.listTasks",
  "orchestration.createTask",
  "orchestration.updateTask",
  "orchestration.deleteTask",
  "orchestration.getTaskSession",
  "orchestration.listApprovals",
  "orchestration.decideApproval",
  "orchestration.listWorkflows",
  "orchestration.createWorkflow",
  "orchestration.updateWorkflow",
  "orchestration.deleteWorkflow",
  "orchestration.listWorkflowRuns",
  "orchestration.triggerWorkflow",
  "orchestration.listAutomations",
  "orchestration.createAutomation",
  "orchestration.updateAutomation",
  "orchestration.deleteAutomation",
  "orchestration.listAutomationRuns",
  "orchestration.triggerAutomation",
  "orchestration.listChannels",
  "orchestration.listChannelRuns",
];

const ALLOWED_METHODS = new Set<string>(ORCHESTRATION_RENDERER_METHODS);

/** Validate the native page boundary before a request reaches host-core. */
export function readOrchestrationRequest(input: unknown): OrchestrationRequest {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("orchestration request must be an object");
  }
  const candidate = input as { method?: unknown; params?: unknown };
  if (typeof candidate.method !== "string" || !ALLOWED_METHODS.has(candidate.method)) {
    throw new Error("orchestration method is not allowed");
  }
  if (
    candidate.params !== undefined &&
    (!candidate.params || typeof candidate.params !== "object" || Array.isArray(candidate.params))
  ) {
    throw new Error("orchestration params must be an object");
  }
  return {
    method: candidate.method as OrchestrationMethod,
    params: (candidate.params ?? {}) as Record<string, unknown>,
  };
}

export type OrchestrationIpcDependencies = {
  registrar: IpcRegistrar;
  getHost: () => HostProcess | null;
};

/**
 * Native orchestration pages use the same host-core domain as plugins. The
 * allow-list deliberately excludes credential reads and internal maintenance
 * RPCs; the renderer never gets a generic host request channel.
 */
export function registerOrchestrationIpc({ registrar, getHost }: OrchestrationIpcDependencies): void {
  registrar.handle(IPC.invoke.orchestrationRequest, async (input: unknown) => {
    const host = getHost();
    if (!host) throw new Error("host unavailable");
    const request = readOrchestrationRequest(input);
    return host.call(request.method, request.params);
  });
}
