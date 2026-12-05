import type { SessionSummary } from "@trail/shared";
import { isRemoteSession } from "./remote-session-safety.ts";
import type { ProjectMeta, SessionMeta } from "./sidebar-preferences";

export function normalizeProjectPath(projectPath?: string | null): string | null {
  const value = projectPath?.trim();
  if (!value) return null;

  let normalized = value.replace(/\\/g, "/");
  // Strip the Windows extended-length prefix (`//?/C:/...` → `C:/...`)
  if (/^\/\/\?\/[A-Za-z]:\//.test(normalized)) {
    normalized = normalized.slice(4);
  }
  // Remove trailing slashes but keep the one after a drive letter (e.g. `C:/`)
  normalized = normalized.replace(/(?<![A-Za-z]:)\/+$/, "");
  return normalized || "/";
}

export function sessionMatchesProject(
  session: Pick<SessionSummary, "projectPath"> & Partial<Pick<SessionSummary, "source" | "id">>,
  projectPath?: string | null,
): boolean {
  if (session.source === "remote" || session.id?.startsWith("remote:")) return false;
  return normalizeProjectPath(session.projectPath) === normalizeProjectPath(projectPath);
}

/** Return normalized project paths belonging to sessions added by a refresh. */
export function projectPathsForNewSessions(
  previousSessions: readonly Pick<SessionSummary, "id">[],
  nextSessions: readonly (Pick<SessionSummary, "id" | "projectPath"> & Partial<Pick<SessionSummary, "source">>)[],
): string[] {
  const previousIds = new Set(previousSessions.map((session) => session.id));
  const paths = new Set<string>();
  for (const session of nextSessions) {
    if (isRemoteSession(session)) continue;
    if (previousIds.has(session.id)) continue;
    const path = normalizeProjectPath(session.projectPath);
    if (path) paths.add(path);
  }
  return [...paths];
}

export function groupSidebarSessions(
  sessions: SessionSummary[],
  projectPath?: string | null,
): {
  projectSessions: SessionSummary[];
  temporarySessions: SessionSummary[];
} {
  const normalizedProjectPath = normalizeProjectPath(projectPath);

  return {
    projectSessions: normalizedProjectPath
      ? sessions.filter(
          (session) => normalizeProjectPath(session.projectPath) === normalizedProjectPath,
        )
      : [],
    temporarySessions: sessions.filter(
      (session) => normalizeProjectPath(session.projectPath) === null,
    ),
  };
}

export type SessionSubGroupKind = "task" | "role" | "chat";

export type SessionSubGroup = {
  key: string;
  kind: SessionSubGroupKind;
  /** Code or id attached to the role/task link; empty for the chat group. */
  value: string;
  sessions: SessionSummary[];
};

export type SessionSourceGroup = {
  sourceId: string;
  label: string;
  sessions: SessionSummary[];
  /**
   * Optional ownership-based sub groups inside one source group. Present only
   * when at least one session carries an orchestration role/kind/task link.
   * Unbound sessions fall into the `chat` sub group.
   */
  subgroups?: SessionSubGroup[];
};

/**
 * Derive the orchestration ownership sub group for a session. Task-bound
 * sessions group under their task; role-bound sessions group under their bot;
 * everything else stays in a generic chat sub group. Department sub grouping
 * is deferred until the ownership link carries a department reference.
 */
function sessionSubGroup(
  session: SessionSummary,
): { kind: SessionSubGroupKind; value: string } | null {
  if (session.kind === "task" && session.taskId) {
    return { kind: "task", value: session.taskId };
  }
  if (session.roleCode) {
    return { kind: "role", value: session.roleCode };
  }
  return null;
}

/**
 * Group sessions imported under a plugin `contributes.sessionSources` by their
 * source id. Pinned sessions stay in the global pin section and are excluded
 * here; the label falls back to the source id when the origin stores no label.
 */
export function groupSessionsBySource(
  sessions: readonly SessionSummary[],
  pinnedIds: ReadonlySet<string>,
  compare: (a: SessionSummary, b: SessionSummary) => number,
): SessionSourceGroup[] {
  const groups = new Map<string, SessionSourceGroup>();
  for (const session of sessions) {
    const sourceId = session.sessionSource;
    if (!sourceId || pinnedIds.has(session.id)) continue;
    let group = groups.get(sourceId);
    if (!group) {
      group = { sourceId, label: session.sessionSourceLabel || sourceId, sessions: [] };
      groups.set(sourceId, group);
    }
    group.sessions.push(session);
  }
  for (const group of groups.values()) {
    group.sessions.sort(compare);
    const owned = group.sessions
      .map((session) => sessionSubGroup(session))
      .filter((sub): sub is { kind: SessionSubGroupKind; value: string } => Boolean(sub));
    if (owned.length === 0) continue;

    const subs = new Map<string, SessionSubGroup>();
    for (const session of group.sessions) {
      const match = sessionSubGroup(session);
      const kind = match?.kind ?? "chat";
      const value = match?.value ?? "";
      const key = match ? `${match.kind}:${match.value}` : "chat";
      let sub = subs.get(key);
      if (!sub) {
        sub = { key, kind, value, sessions: [] };
        subs.set(key, sub);
      }
      sub.sessions.push(session);
    }
    for (const sub of subs.values()) sub.sessions.sort(compare);
    group.subgroups = [...subs.values()].sort((a, b) => a.key.localeCompare(b.key));
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function sessionArchived(session: SessionSummary, meta: SessionMeta | undefined): boolean {  return Boolean(meta?.archived || (session as SessionSummary & { archived?: boolean }).archived);
}

export function sessionPinned(session: SessionSummary, meta: SessionMeta | undefined): boolean {
  return Boolean(meta?.pinned || (session as SessionSummary & { pinned?: boolean }).pinned);
}

/** Pins are global shortcuts; project retention and dates do not limit discovery. */
export function getGlobalPinnedSessions(
  sessions: SessionSummary[],
  sessionMeta: Record<string, SessionMeta>,
  projectMeta: Record<string, ProjectMeta>,
  showArchived: boolean,
): SessionSummary[] {
  return sessions.filter((session) => {
    if (!sessionPinned(session, sessionMeta[session.id])) return false;
    const path = normalizeProjectPath(session.projectPath);
    const project = path ? (projectMeta[path] ?? projectMeta[session.projectPath!]) : undefined;
    return (
      showArchived || (!sessionArchived(session, sessionMeta[session.id]) && !project?.archived)
    );
  });
}
