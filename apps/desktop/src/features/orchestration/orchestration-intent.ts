export type OrchestrationCreateTarget = "tasks" | "workflows" | "bots" | "automation";

let pendingCreate: OrchestrationCreateTarget | null = null;

/** Carry a one-shot create intent through Trail's existing page router. */
export function requestOrchestrationCreate(target: OrchestrationCreateTarget): void {
  pendingCreate = target;
}

export function peekOrchestrationCreate(target: OrchestrationCreateTarget): boolean {
  return pendingCreate === target;
}

export function consumeOrchestrationCreate(target: OrchestrationCreateTarget): boolean {
  if (pendingCreate !== target) return false;
  pendingCreate = null;
  return true;
}
