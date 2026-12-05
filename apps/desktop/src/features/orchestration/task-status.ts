/**
 * Task / subtask status presentation.
 *
 * Ported from EvoFlow `evopanel/src/lib/task-status-label.js`
 * (Copyright (c) 2026 景银泰 / EvovexAI, PolyForm Noncommercial 1.0.0).
 * The status vocabulary, normalization rules, grouping, tab matching and
 * execution-progress semantics below are copied verbatim from that upstream
 * file so the Trail orchestration surface reports task state the same way.
 * See `docs/implementation/evoflow-architecture-porting-plan.md` §8 and the
 * repository NOTICE for attribution.
 *
 * Trail-specific additions are confined to the `TRAIL_STATUS_MAP` adapter at
 * the end of this file: the Trail host status enum
 * (`proposed | pending_approval | approved | rejected | executing | completed | failed`)
 * is translated into the upstream vocabulary before any shared rule runs.
 * The upstream rules themselves are not modified.
 */

export type UnifiedTaskStatus =
  | "inbox"
  | "pending"
  | "planning"
  | "queued"
  | "running"
  | "waiting_confirmation"
  | "completed"
  | "failed"
  | "cancelled";

export const UNIFIED_STATUS_ZH: Record<UnifiedTaskStatus, string> = {
  inbox: "待办",
  pending: "待处理",
  planning: "规划中",
  queued: "待执行",
  running: "执行中",
  waiting_confirmation: "待确认",
  completed: "已完成",
  failed: "异常",
  cancelled: "已取消",
};

/** Legacy / fine-grained status keys → label. Unified display prefers UNIFIED_STATUS_ZH. */
const STATUS_ZH: Record<string, string> = {
  inbox: "待办",
  pending: "待处理",
  planning: "规划中",
  planned: "待执行",
  queued: "待执行",
  executing: "执行中",
  in_progress: "执行中",
  running: "执行中",
  active: "执行中",
  paused: "已暂停",
  awaiting_close: "待确认",
  reviewed: "已完成",
  completed: "已完成",
  done: "已完成",
  success: "已完成",
  failed: "异常",
  error: "异常",
  cancelled: "已取消",
  canceled: "已取消",
  timed_out: "异常",
  blocked: "待处理",
  verifying: "执行中",
  reflecting: "执行中",
  idle: "待处理",
  req_confirm: "待确认",
  waiting_user: "待确认",
  waiting_confirmation: "待确认",
  plan_ready: "待执行",
  awaiting_exec: "待执行",
  waiting_dispatch: "执行中",
  archived: "已完成",
  deleted: "已取消",
};

const RUNNING_STATUSES = new Set([
  "executing",
  "in_progress",
  "running",
  "active",
  "verifying",
  "reflecting",
  "waiting_dispatch",
]);
const PLANNING_ONLY = new Set(["planning"]);
const QUEUED_STATUSES = new Set(["planned", "plan_ready", "awaiting_exec", "queued"]);
const WAITING_CONFIRM = new Set([
  "req_confirm",
  "waiting_user",
  "awaiting_close",
  "waiting_confirmation",
]);
const PAUSABLE_STATUSES = new Set([
  "pending",
  "planning",
  "planned",
  "executing",
  "running",
  "in_progress",
  "active",
  "awaiting_exec",
  "waiting_dispatch",
  "verifying",
  "reflecting",
  "queued",
]);
const STARTABLE_STATUSES = new Set([
  "pending",
  "paused",
  "awaiting_exec",
  "planned",
  "plan_ready",
  "queued",
]);
const TERMINAL_SUBTASK_OK = new Set(["completed", "done", "success", "reviewed"]);

export function normalizeTaskStatusKey(status: unknown): string {
  return String(status ?? "")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");
}

export function toUnifiedTaskStatus(status: unknown): UnifiedTaskStatus {
  const s = normalizeTaskStatusKey(status);
  if (!s) return "pending";
  if (s === "inbox") return "inbox";
  if (s === "completed" || s === "done" || s === "success" || s === "archived" || s === "reviewed") {
    return "completed";
  }
  if (s === "failed" || s === "error" || s === "timed_out") return "failed";
  if (s === "cancelled" || s === "canceled" || s === "deleted") return "cancelled";
  if (WAITING_CONFIRM.has(s)) return "waiting_confirmation";
  if (QUEUED_STATUSES.has(s)) return "queued";
  if (PLANNING_ONLY.has(s)) return "planning";
  if (RUNNING_STATUSES.has(s)) return "running";
  if (s === "paused" || s === "pending" || s === "idle" || s === "blocked") return "pending";
  return "pending";
}

export function formatUnifiedStatusZh(status: unknown): string {
  return UNIFIED_STATUS_ZH[toUnifiedTaskStatus(status)] || UNIFIED_STATUS_ZH.pending;
}

export function isTaskRunningStatus(status: unknown): boolean {
  return toUnifiedTaskStatus(status) === "running";
}

export function isTaskPlanningStatus(status: unknown): boolean {
  return toUnifiedTaskStatus(status) === "planning";
}

export function isTaskQueuedStatus(status: unknown): boolean {
  return toUnifiedTaskStatus(status) === "queued";
}

export function isTaskWaitingConfirmation(status: unknown): boolean {
  return toUnifiedTaskStatus(status) === "waiting_confirmation";
}

export function isTaskPausableStatus(status: unknown): boolean {
  const key = normalizeTaskStatusKey(status);
  return PAUSABLE_STATUSES.has(key) && key !== "paused";
}

export function isTaskStartableStatus(status: unknown): boolean {
  return STARTABLE_STATUSES.has(normalizeTaskStatusKey(status));
}

/** Cancellable: any status that has not reached a terminal state. */
export function isTaskCancellableStatus(status: unknown): boolean {
  const u = toUnifiedTaskStatus(status);
  return u !== "completed" && u !== "failed" && u !== "cancelled";
}

export function countPausableByScope(
  tasks: ReadonlyArray<{ status?: unknown }> | null | undefined,
  scope: string,
): number {
  const list = Array.isArray(tasks) ? tasks : [];
  if (scope === "running") {
    return list.filter(
      (t) => isTaskRunningStatus(t.status) || isTaskPlanningStatus(t.status),
    ).length;
  }
  return list.filter((t) => isTaskPausableStatus(t.status)).length;
}

export function isSubtaskCompletedStatus(status: unknown): boolean {
  return TERMINAL_SUBTASK_OK.has(normalizeTaskStatusKey(status));
}

export function formatTaskStatusZh(
  status: unknown,
  opts: { fallback?: string } = {},
): string {
  const fallback = opts.fallback ?? "待处理";
  const key = normalizeTaskStatusKey(status);
  if (!key) return fallback;
  if (STATUS_ZH[key]) return STATUS_ZH[key];
  return formatUnifiedStatusZh(status) || fallback;
}

/** CSS modifier for the task-detail subtask tag. */
export function taskStatusTagClass(status: unknown): string {
  const u = toUnifiedTaskStatus(status);
  const map: Record<UnifiedTaskStatus, string> = {
    inbox: "tag--pending",
    pending: "tag--pending",
    planning: "tag--pending",
    queued: "tag--pending",
    running: "tag--executing",
    waiting_confirmation: "tag--paused",
    completed: "tag--completed",
    failed: "tag--failed",
    cancelled: "tag--canceled",
  };
  return map[u] || "tag--subtle";
}

/** Badge class for the sidebar / run manager. */
export function taskStatusBadgeClass(status: unknown): string {
  const u = toUnifiedTaskStatus(status);
  if (u === "completed") return "task-status-completed";
  if (u === "failed") return "task-status-failed";
  if (u === "running" || u === "planning") return "task-status-progress";
  return "task-status-pending";
}

/**
 * Collapse any task/subtask status into a monitoring/filter group:
 *   inbox | executing | planning | pending | paused | completed | failed | cancelled
 */
export function toTaskStatusGroup(status: unknown): string {
  const s = normalizeTaskStatusKey(status);
  if (!s) return "pending";
  if (s === "inbox") return "inbox";
  if (s === "completed" || s === "done" || s === "success" || s === "archived" || s === "reviewed") {
    return "completed";
  }
  if (s === "failed" || s === "error" || s === "timed_out") return "failed";
  if (s === "cancelled" || s === "canceled" || s === "deleted") return "cancelled";
  if (s === "paused") return "paused";
  if (
    s === "executing" ||
    s === "in_progress" ||
    s === "running" ||
    s === "active" ||
    s === "verifying" ||
    s === "reflecting" ||
    s === "waiting_dispatch"
  ) {
    return "executing";
  }
  if (s === "planning") return "planning";
  return "pending";
}

/** Main tab filter: "todo" is every non-terminal task. */
export function taskMatchesStatusTab(status: unknown, tabKey?: string | null): boolean {
  if (!tabKey) return true;
  const u = toUnifiedTaskStatus(status);
  if (tabKey === "todo") {
    return u !== "completed" && u !== "failed" && u !== "cancelled";
  }
  if (tabKey === "inbox") return u === "inbox";
  if (tabKey === "pending") {
    return (
      u === "pending" || u === "planning" || u === "queued" || u === "waiting_confirmation"
    );
  }
  if (tabKey === "executing" || tabKey === "running") return u === "running";
  if (tabKey === "completed") return u === "completed";
  if (tabKey === "failed" || tabKey === "exception") return u === "failed";
  if (tabKey === "cancelled") return u === "cancelled";
  if (tabKey === "planning") return u === "planning";
  return toTaskStatusGroup(status) === tabKey;
}

export type TaskExecutionProgress = {
  unified: UnifiedTaskStatus;
  progress: number | null;
  showPercent: boolean;
  label: string;
  subtaskCount: number;
  completedCount: number;
};

/**
 * Execution progress, kept separate from the phase status:
 * - planning / queued never show a fake 100%
 * - cancelled keeps only real progress, otherwise null ("--")
 * - completed is 100
 * - running / waiting_confirmation derive from subtasks or the progress field
 */
export function computeTaskExecutionProgress(
  task: { status?: unknown; progress?: unknown; subtasks?: ReadonlyArray<{ status?: unknown }> } | null | undefined,
  subtasks?: ReadonlyArray<{ status?: unknown }> | null,
): TaskExecutionProgress {
  const list =
    Array.isArray(subtasks) && subtasks.length
      ? subtasks
      : Array.isArray(task?.subtasks)
        ? task!.subtasks!
        : [];
  const subtaskCount = list.length;
  const completedCount = list.filter((s) => isSubtaskCompletedStatus(s.status)).length;
  const u = toUnifiedTaskStatus(task?.status);
  const raw = Number(task?.progress);
  const rawOk = Number.isFinite(raw) && raw >= 0 ? Math.round(Math.min(100, raw)) : null;

  let progress: number | null = null;
  let showPercent = false;
  let label = formatUnifiedStatusZh(task?.status);

  if (u === "completed") {
    progress = 100;
    showPercent = true;
    label = "已完成";
  } else if (u === "cancelled") {
    if (rawOk != null && rawOk > 0 && rawOk < 100) {
      progress = rawOk;
      showPercent = true;
    } else if (subtaskCount > 0 && completedCount > 0 && completedCount < subtaskCount) {
      progress = Math.round((completedCount / subtaskCount) * 100);
      showPercent = true;
    } else {
      progress = null;
      showPercent = false;
    }
    label = "已取消";
  } else if (u === "planning") {
    progress = null;
    showPercent = false;
    label = "规划中";
  } else if (u === "queued") {
    progress = null;
    showPercent = false;
    label = "规划已完成，等待执行";
  } else if (u === "pending") {
    progress = null;
    showPercent = false;
    label = formatTaskStatusZh(task?.status, { fallback: "待处理" });
  } else if (u === "running" || u === "waiting_confirmation" || u === "failed") {
    if (subtaskCount > 0) {
      progress = Math.round((completedCount / subtaskCount) * 100);
      showPercent = true;
    } else if (rawOk != null && rawOk > 0) {
      progress = rawOk;
      showPercent = true;
    } else {
      progress = 0;
      showPercent = u === "running";
    }
    if (u === "waiting_confirmation") label = "待确认";
    else if (u === "failed") label = "异常";
    else label = "执行中";
  }

  return { unified: u, progress, showPercent, label, subtaskCount, completedCount };
}

// ---------------------------------------------------------------------------
// Trail adapter (Trail-authored, not upstream): the host task enum
// (`proposed | pending_approval | approved | rejected | executing | completed | failed`)
// translated into the upstream vocabulary before the shared rules above run.
// ---------------------------------------------------------------------------

/** Host status → upstream status the shared rules already understand. */
export const TRAIL_STATUS_MAP: Record<string, string> = {
  proposed: "pending",
  pending_approval: "waiting_confirmation",
  approved: "queued",
  rejected: "cancelled",
  executing: "running",
  completed: "completed",
  failed: "failed",
};

/** Translate one Trail host task status into the upstream status vocabulary. */
export function fromTrailStatus(status: unknown): string {
  const key = normalizeTaskStatusKey(status);
  return TRAIL_STATUS_MAP[key] ?? key;
}
