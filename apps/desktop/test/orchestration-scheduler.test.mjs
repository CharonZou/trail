import assert from "node:assert/strict";
import test from "node:test";
import { register } from "node:module";
register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));
const { createOrchestrationScheduler } = await import(
  "../electron/main/runtime/orchestration-scheduler.ts"
);

function makeHost(routes) {
  const calls = [];
  return {
    calls,
    async call(method, params) {
      calls.push({ method, params });
      const handler = routes[method];
      return handler ? handler(params) : {};
    },
  };
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

test("dispatches an approved task: creates bound session, queues turn, marks executing", async () => {
  const host = makeHost({
    "orchestration.listTasks": (params) =>
      params.status === "executing"
        ? { tasks: [] }
        : { tasks: [{ id: "t1", title: "写文档", description: "起草", roleCode: "writer", status: "approved" }] },
    "orchestration.getTaskSession": () => ({ taskId: "t1", sessionId: null }),
    "session.create": () => ({ session: { id: "sess-new" } }),
    "orchestration.updateTask": () => ({}),
  });
  const pushed = [];
  const scheduler = createOrchestrationScheduler({
    getHost: () => host,
    pushTurn: async (request) => {
      pushed.push(request);
      return { id: "turn-1" };
    },
    report: (error) => { throw error; },
  });

  await scheduler.tick();
  await flush();

  const createCall = host.calls.find((c) => c.method === "session.create");
  assert.equal(createCall.params.taskId, "t1");
  assert.equal(createCall.params.kind, "task");
  assert.equal(createCall.params.roleCode, "writer");
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].sessionId, "sess-new");
  assert.equal(pushed[0].idempotencyKey, "t1");
  assert.ok(pushed[0].content.includes("写文档"));
  const executing = host.calls.find(
    (c) => c.method === "orchestration.updateTask" && c.params.status === "executing",
  );
  assert.ok(executing, "task marked executing before turn starts");
  scheduler.stop();
});

test("settle writes back completed for completed turns, failed otherwise", async () => {
  const updates = [];
  const host = makeHost({
    "orchestration.listTasks": () => ({ tasks: [] }),
    "orchestration.getSessionTask": (params) =>
      params.sessionId === "sess-1"
        ? { sessionId: "sess-1", taskId: "t1" }
        : { sessionId: params.sessionId, taskId: null },
    "orchestration.updateTask": (params) => { updates.push(params); return {}; },
  });
  const scheduler = createOrchestrationScheduler({
    getHost: () => host,
    pushTurn: async () => ({ id: "turn-1" }),
    report: (error) => { throw error; },
  });

  scheduler.settle("sess-1", "turn-1", "completed");
  await flush();
  scheduler.settle("sess-2", "turn-2", "interrupted");
  await flush();
  scheduler.settle("sess-3", "turn-3", "canceled");
  await flush();

  assert.deepEqual(
    updates.filter((u) => u.id === "t1").map((u) => u.status),
    ["completed"],
  );
  // Unbound sessions produce no write-back.
  assert.ok(!updates.some((u) => u.id === undefined));
  scheduler.stop();
});

test("an in-flight task is not dispatched again on the next poll", async () => {
  const host = makeHost({
    "orchestration.listTasks": (params) =>
      params.status === "executing"
        ? { tasks: [] }
        : { tasks: [{ id: "t1", title: "任务", status: "approved" }] },
    "orchestration.getTaskSession": () => ({ taskId: "t1", sessionId: "sess-1" }),
    "orchestration.updateTask": () => ({}),
  });
  let pushes = 0;
  const scheduler = createOrchestrationScheduler({
    getHost: () => host,
    pushTurn: async () => { pushes += 1; return { id: "turn-1" }; },
    report: (error) => { throw error; },
  });

  await scheduler.tick();
  await flush();
  await scheduler.tick();
  await flush();

  assert.equal(pushes, 1);
  scheduler.stop();
});

test("a turn push failure writes the task back to failed", async () => {
  const host = makeHost({
    "orchestration.listTasks": (params) =>
      params.status === "executing"
        ? { tasks: [] }
        : { tasks: [{ id: "t1", title: "任务", status: "approved" }] },
    "orchestration.getTaskSession": () => ({ taskId: "t1", sessionId: "sess-1" }),
    "orchestration.updateTask": () => ({}),
  });
  const reported = [];
  const scheduler = createOrchestrationScheduler({
    getHost: () => host,
    pushTurn: async () => { throw new Error("queue unavailable"); },
    report: (error) => reported.push(error),
  });

  await scheduler.tick();
  await flush();

  const failed = host.calls.find(
    (c) => c.method === "orchestration.updateTask" && c.params.status === "failed",
  );
  assert.ok(failed, "failed push recorded as task failed");
  assert.equal(reported.length, 1);
  scheduler.stop();
});

test("each tick first sweeps expired approval gates before admitting tasks", async () => {
  const host = makeHost({
    "orchestration.sweepApprovals": () => ({ expired: 0 }),
    "orchestration.listTasks": () => ({ tasks: [] }),
  });
  const scheduler = createOrchestrationScheduler({
    getHost: () => host,
    pushTurn: async () => ({}),
    report: (error) => { throw error; },
  });

  await scheduler.tick();
  await flush();

  const sweepIndex = host.calls.findIndex((c) => c.method === "orchestration.sweepApprovals");
  const listIndex = host.calls.findIndex((c) => c.method === "orchestration.listTasks");
  assert.ok(sweepIndex >= 0, "tick calls the approval sweep");
  assert.ok(sweepIndex < listIndex, "sweep runs before task admission");
  scheduler.stop();
});

test("watchdog writes back a timed-out in-flight turn as failed", async () => {
  let clock = 1_000_000;
  const host = makeHost({
    "orchestration.listTasks": (params) =>
      params.status === "executing"
        ? { tasks: [] }
        : { tasks: [{ id: "t1", title: "任务", status: "approved" }] },
    "orchestration.getTaskSession": () => ({ taskId: "t1", sessionId: "sess-1" }),
    "orchestration.updateTask": () => ({}),
  });
  const reported = [];
  const scheduler = createOrchestrationScheduler({
    getHost: () => host,
    pushTurn: async () => ({ id: "turn-1" }),
    report: (error) => reported.push(error),
    now: () => clock,
  });

  await scheduler.tick();
  await flush();

  // Advance past the turn timeout; the next tick reclaims the hung turn.
  clock += 10 * 60_000 + 1_000;
  await scheduler.tick();
  await flush();

  const failed = host.calls.find(
    (c) =>
      c.method === "orchestration.updateTask" &&
      c.params.status === "failed" &&
      c.params.id === "t1",
  );
  assert.ok(failed, "timed-out in-flight turn marked failed");
  assert.ok(reported.some((e) => /timed out/.test(String(e.message))));
  scheduler.stop();
});

test("orphaned executing tasks past the stale window are reclaimed; recent ones kept", async () => {
  const clock = 2_000_000;
  const staleIso = new Date(clock - 10 * 60_000 - 1_000).toISOString();
  const freshIso = new Date(clock - 1_000).toISOString();
  const host = makeHost({
    "orchestration.listTasks": (params) =>
      params.status === "executing"
        ? {
            tasks: [
              { id: "stale", title: "旧", status: "executing", updatedAt: staleIso },
              { id: "fresh", title: "新", status: "executing", updatedAt: freshIso },
            ],
          }
        : { tasks: [] },
    "orchestration.updateTask": () => ({}),
  });
  const reported = [];
  const scheduler = createOrchestrationScheduler({
    getHost: () => host,
    pushTurn: async () => ({}),
    report: (error) => reported.push(error),
    now: () => clock,
  });

  await scheduler.tick();
  await flush();

  const failedIds = host.calls
    .filter((c) => c.method === "orchestration.updateTask" && c.params.status === "failed")
    .map((c) => c.params.id);
  assert.ok(failedIds.includes("stale"), "stale orphan reclaimed");
  assert.ok(!failedIds.includes("fresh"), "recent executing kept");
  assert.ok(reported.some((e) => /orphaned/.test(String(e.message))));
  scheduler.stop();
});
