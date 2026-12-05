import type { AppState } from "../../stores/app-state";
import { isOrchestrationWorkbench, type WorkbenchEntry } from "./workbench-registry";

export type WorkbenchNavigationPage = AppState["page"];

/**
 * Functional destinations in the ordinary Trail surface.
 *
 * Product integration (not application switching): the everyday Trail shell
 * only offers extensions. The mode center is gone; a mode is entered from its
 * marketplace card, and leaves through the exit control inside the mode.
 */
export const NORMAL_WORKBENCH_NAVIGATION = ["plugins"] as const;

/**
 * Trail's orchestration surface: the workbench home and the orchestration
 * domains, then the host pages reused for knowledge, assets and applications.
 * Leaving the mode is an explicit control inside the surface, not a nav entry.
 */
export const ORCHESTRATION_WORKBENCH_NAVIGATION = [
  "orchestration",
  "tasks",
  "workflows",
  "bots",
  "automation",
  "knowledge",
  "assets",
  "apps",
] as const;

const ORCHESTRATION_ONLY_PAGES: ReadonlySet<string> = new Set([
  "orchestration",
  "tasks",
  "workflows",
  "bots",
  "automation",
]);

export function workbenchNavigation(
  entry: WorkbenchEntry | undefined,
): readonly WorkbenchNavigationPage[] {
  return isOrchestrationWorkbench(entry)
    ? ORCHESTRATION_WORKBENCH_NAVIGATION
    : NORMAL_WORKBENCH_NAVIGATION;
}

/** Pages that cannot remain visible after leaving orchestration mode. */
export function isOrchestrationOnlyPage(page: string): boolean {
  return ORCHESTRATION_ONLY_PAGES.has(page);
}
