/**
 * Orchestration execution scheduler (B2b).
 *
 * The host polls approved orchestration tasks, resolves (or creates) their
 * bound session, queues one turn through the existing agent queue, and writes
 * the task terminal status back when the turn settles. The scheduler owns
 * admission and status write-back only; the actual model turn runs through
 * the unchanged Agent Host / runtime path.
 *
 * Lifecycle mirrors `createScheduledRunner`: a 30s unref'd interval, in-flight
 * guard map to avoid double dispatch, and full cleanup on `stop()`. Turn-level
 * timeout watchdog, retry and run-record persistence are a later iteration.
 */

type Host = { call<T>(method: string, params?: Record<string, unknown>): Promise<T> };

type OrchestrationTask = {
  id: string;
  roleCode?: string;
  title: string;
  description?: string;
  source?: string;
  status: string;
  updatedAt?: string;
};

type TaskSession = { taskId: string; sessionId: string | null };
type SessionTask = { sessionId: string; taskId: string | null };

type PushTurnRequest = {
  sessionId: string;
  content: string;
  idempotencyKey: string;
};

type InFlightEntry = { turnId: string; startedAt: number };

export type OrchestrationSchedulerDeps = {
  getHost: () => Host | null;
  /** Queue one turn through the existing agent queue (bridge `queue.push`). */
  pushTurn: (request: PushTurnRequest) => Promise<{ id?: string }>;
  report: (error: unknown) => void;
  /** Injectable clock for timeout/watchdog tests; defaults to `Date.now`. */
  now?: () => number;
};

const POLL_INTERVAL_MS = 30_000;
/** A turn admitted this process lifetime that does not settle within this
 * window is written back failed rather than left hanging in `executing`. */
const TURN_TIMEOUT_MS = 10 * 60_000;
/** An `executing` task with no in-flight record after this window is assumed
 * orphaned by a previous process lifetime and reclaimed as failed. */
const STALE_EXECUTING_MS = 10 * 60_000;

function buildPrompt(task: OrchestrationTask): string {
  const description = (task.description ?? "").trim();
  return description
    ? `请执行编排任务「${task.title}」。\n任务说明：${description}`
    : `请执行编排任务「${task.title}」。`;
}

export function createOrchestrationScheduler(deps: OrchestrationSchedulerDeps) {
  let stopped = false;
  let polling = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const now = deps.now ?? (() => Date.now());
  // taskId -> in-flight turn admitted this process lifetime.
  const inFlight = new Map<string, InFlightEntry>();

  async function resolveSession(task: OrchestrationTask, host: Host): Promise<string> {
    const bound = await host.call<TaskSession>("orchestration.getTaskSession", {
      taskId: task.id,
    });
    if (bound.sessionId) return bound.sessionId;

    const created = await host.call<{ session: { id: string } }>("session.create", {
      title: `编排任务：${task.title}`,
      ...(task.roleCode ? { roleCode: task.roleCode } : {}),
      kind: "task",
      taskId: task.id,
    });
    return created.session.id;
  }

  async function admit(task: OrchestrationTask, host: Host): Promise<void> {
    if (inFlight.has(task.id)) return;
    inFlight.set(task.id, { turnId: "", startedAt: now() });
    try {
      const sessionId = await resolveSession(task, host);
      // approved -> executing is a legal transition; the write-back reuses
      // the shared updateTask guard so a terminal task cannot be resurrected.
      await host.call("orchestration.updateTask", { id: task.id, status: "executing" });
      const turn = await deps.pushTurn({
        sessionId,
        content: buildPrompt(task),
        idempotencyKey: task.id,
      });
      inFlight.set(task.id, { turnId: turn.id ?? "", startedAt: now() });
    } catch (error) {
      inFlight.delete(task.id);
      // Best-effort failure write-back; do not let a stuck `executing` linger.
      try {
        await host.call("orchestration.updateTask", { id: task.id, status: "failed" });
      } catch {
        // Persistence of the failure status itself is non-fatal.
      }
      deps.report(error);
    }
  }

  /** Close out in-flight turns that have not settled within the timeout. */
  function watchdog(host: Host): void {
    const deadline = now() - TURN_TIMEOUT_MS;
    for (const [taskId, entry] of inFlight) {
      if (entry.startedAt >= deadline) continue;
      inFlight.delete(taskId);
      void (async () => {
        try {
          await host.call("orchestration.updateTask", { id: taskId, status: "failed" });
        } catch {
          // Best-effort reclaim; the stale-executing sweep retries next tick.
        }
        deps.report(new Error(`orchestration turn timed out for task ${taskId}`));
      })();
    }
  }

  /** Reclaim `executing` tasks with no in-flight record after a restart. Such
   * rows were left behind by a previous process lifetime; recent ones are left
   * alone in case recovery is still in flight. */
  async function reclaimOrphanedExecuting(host: Host): Promise<void> {
    const { tasks } = await host.call<{ tasks: OrchestrationTask[] }>(
      "orchestration.listTasks",
      { status: "executing" },
    );
    const staleDeadline = now() - STALE_EXECUTING_MS;
    for (const task of tasks) {
      if (!task.id || inFlight.has(task.id)) continue;
      const updatedMs = task.updatedAt ? Date.parse(task.updatedAt) : NaN;
      if (Number.isFinite(updatedMs) && updatedMs > staleDeadline) continue;
      try {
        await host.call("orchestration.updateTask", { id: task.id, status: "failed" });
      } catch {
        // Best-effort; retried on the next poll.
      }
      deps.report(new Error(`orchestration task ${task.id} orphaned after restart`));
    }
  }

  async function tick(): Promise<void> {
    if (stopped || polling) return;
    const host = deps.getHost();
    if (!host) return;
    polling = true;
    try {
      // Periodic sweep closes out pending gates whose deadline has passed, so
      // expiry does not depend on a later list or decision call. Best-effort:
      // a sweep failure must not block task admission this cycle.
      try {
        await host.call("orchestration.sweepApprovals", {});
      } catch (error) {
        deps.report(error);
      }
      watchdog(host);
      await reclaimOrphanedExecuting(host);
      const { tasks } = await host.call<{ tasks: OrchestrationTask[] }>(
        "orchestration.listTasks",
        { status: "approved" },
      );
      for (const task of tasks) {
        if (stopped) break;
        if (!task.id || inFlight.has(task.id)) continue;
        void admit(task, host);
      }
    } catch (error) {
      deps.report(error);
    } finally {
      polling = false;
    }
  }

  /** Turn-settled hook wired to the bridge `onTurnSettled` callback. */
  function settle(
    sessionId: string,
    turnId: string,
    status: "completed" | "failed" | "interrupted" | "canceled",
  ): void {
    if (stopped) return;
    const host = deps.getHost();
    if (!host) return;
    void (async () => {
      try {
        const bound = await host.call<SessionTask>("orchestration.getSessionTask", {
          sessionId,
        });
        const taskId = bound.taskId;
        if (!taskId) return;
        // Reconcile against the in-flight turn when one is recorded.
        const recorded = inFlight.get(taskId);
        const recordedTurn = recorded?.turnId ?? "";
        if (recordedTurn && turnId && recordedTurn !== turnId) return;

        const terminal = status === "completed" ? "completed" : "failed";
        await host.call("orchestration.updateTask", { id: taskId, status: terminal });
        inFlight.delete(taskId);
      } catch (error) {
        deps.report(error);
      }
    })();
  }

  return {
    tick,
    settle,
    start() {
      if (timer || stopped) return;
      timer = setInterval(() => void tick(), POLL_INTERVAL_MS);
      timer.unref();
      void tick();
    },
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = undefined;
      inFlight.clear();
    },
  };
}

export type OrchestrationScheduler = ReturnType<typeof createOrchestrationScheduler>;
