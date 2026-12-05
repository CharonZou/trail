import type { SessionSummary } from "@trail/shared";
import type { ProjectMeta, SessionMeta } from "../../lib/sidebar-preferences";
import { normalizeProjectPath, sessionArchived } from "../../lib/sidebar-session-groups";
import { isRemoteSession } from "../../lib/remote-session-safety";
import { listableSessions } from "../../lib/session-origin";

/**
 * Pure model behind the orchestration thread sidebar. It reads the same Trail
 * session list the ordinary sidebar uses; nothing here talks to EvoFlow.
 */

export const UNASSIGNED_GROUP_KEY = "__unassigned__";

export type OrchestrationThreadGroup = {
  key: string;
  label: string;
  path: string | null;
  sessions: SessionSummary[];
  latest: number;
};

export type OrchestrationWorkspaceOption = {
  value: string;
  label: string;
};

function sessionTime(value: string | undefined): number {
  const parsed = value ? Date.parse(value) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

export function projectLabel(path: string): string {
  const clean = path.replace(/[\\/]+$/, "");
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || path;
}

/** Sessions the orchestration thread list may show: listable, local, live. */
export function orchestrationThreads(
  sessions: readonly SessionSummary[],
  sessionMeta: Record<string, SessionMeta>,
): SessionSummary[] {
  return listableSessions(sessions).filter(
    (session) => !isRemoteSession(session) && !sessionArchived(session, sessionMeta[session.id]),
  );
}

/** Distinct project paths behind the threads, labeled like the sidebar does. */
export function orchestrationWorkspaces(
  threads: readonly SessionSummary[],
  projectMeta: Record<string, ProjectMeta>,
): OrchestrationWorkspaceOption[] {
  const paths = new Map<string, string>();
  for (const session of threads) {
    const path = normalizeProjectPath(session.projectPath);
    if (!path) continue;
    const meta = projectMeta[path] ?? projectMeta[session.projectPath ?? ""];
    paths.set(path, meta?.name?.trim() || projectLabel(path));
  }
  return [...paths.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Group threads by their project folder. The unassigned bucket always sorts
 * last; folders are ordered by their most recent thread.
 */
export function orchestrationThreadGroups(
  threads: readonly SessionSummary[],
  options: {
    workspace?: string | null;
    projectMeta: Record<string, ProjectMeta>;
    unassignedLabel: string;
  },
): OrchestrationThreadGroup[] {
  const { workspace, projectMeta, unassignedLabel } = options;
  const buckets = new Map<string, OrchestrationThreadGroup>();
  for (const session of threads) {
    const path = normalizeProjectPath(session.projectPath);
    if (workspace && path !== workspace) continue;
    const key = path ?? UNASSIGNED_GROUP_KEY;
    let group = buckets.get(key);
    if (!group) {
      const label = path
        ? (projectMeta[path]?.name?.trim() || projectLabel(path))
        : unassignedLabel;
      group = { key, label, path, sessions: [], latest: 0 };
      buckets.set(key, group);
    }
    group.sessions.push(session);
    group.latest = Math.max(group.latest, sessionTime(session.updatedAt));
  }
  const ordered = [...buckets.values()].sort((a, b) => {
    if (a.path === null) return b.path === null ? 0 : 1;
    if (b.path === null) return -1;
    return b.latest - a.latest;
  });
  for (const group of ordered) {
    group.sessions.sort((a, b) => sessionTime(b.updatedAt) - sessionTime(a.updatedAt));
  }
  return ordered;
}

/** Compact MM-DD date column used by the ported list rows. */
export function compactThreadDate(value: string | undefined): string {
  if (!value) return "";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "";
  const date = new Date(parsed);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}-${day}`;
}
