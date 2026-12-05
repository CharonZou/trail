import assert from "node:assert/strict";
import test from "node:test";

import {
  UNIFIED_STATUS_ZH,
  computeTaskExecutionProgress,
  formatTaskStatusZh,
  formatUnifiedStatusZh,
  fromTrailStatus,
  isTaskCancellableStatus,
  isTaskPausableStatus,
  isTaskStartableStatus,
  normalizeTaskStatusKey,
  taskMatchesStatusTab,
  taskStatusBadgeClass,
  taskStatusTagClass,
  toTaskStatusGroup,
  toUnifiedTaskStatus,
} from "../src/features/orchestration/task-status.ts";

test("normalize folds case, whitespace and dashes", () => {
  assert.equal(normalizeTaskStatusKey("  In-Progress "), "in_progress");
  assert.equal(normalizeTaskStatusKey(null), "");
});

test("unified status covers the upstream vocabulary", () => {
  const cases = {
    inbox: "inbox",
    pending: "pending",
    planning: "planning",
    planned: "queued",
    queued: "queued",
    executing: "running",
    in_progress: "running",
    running: "running",
    active: "running",
    verifying: "running",
    reflecting: "running",
    waiting_dispatch: "running",
    awaiting_close: "waiting_confirmation",
    req_confirm: "waiting_confirmation",
    waiting_user: "waiting_confirmation",
    paused: "pending",
    blocked: "pending",
    idle: "pending",
    completed: "completed",
    done: "completed",
    success: "completed",
    archived: "completed",
    reviewed: "completed",
    failed: "failed",
    error: "failed",
    timed_out: "failed",
    cancelled: "cancelled",
    canceled: "cancelled",
    deleted: "cancelled",
  };
  for (const [input, expected] of Object.entries(cases)) {
    assert.equal(toUnifiedTaskStatus(input), expected, `status ${input}`);
  }
  assert.equal(toUnifiedTaskStatus(undefined), "pending");
  assert.equal(toUnifiedTaskStatus("totally-unknown"), "pending");
});

test("labels come from the unified table", () => {
  assert.equal(formatUnifiedStatusZh("executing"), "执行中");
  assert.equal(formatUnifiedStatusZh("timed_out"), "异常");
  assert.equal(UNIFIED_STATUS_ZH.queued, "待执行");
  assert.equal(formatTaskStatusZh("paused"), "已暂停");
  assert.equal(formatTaskStatusZh("paused-but-forced-hint", { fallback: "待处理" }), "待处理");
});

test("pausable / startable / cancellable predicates", () => {
  assert.equal(isTaskPausableStatus("executing"), true);
  assert.equal(isTaskPausableStatus("paused"), false);
  assert.equal(isTaskPausableStatus("completed"), false);
  assert.equal(isTaskStartableStatus("queued"), true);
  assert.equal(isTaskStartableStatus("running"), false);
  assert.equal(isTaskCancellableStatus("waiting_confirmation"), true);
  assert.equal(isTaskCancellableStatus("cancelled"), false);
});

test("groups collapse fine-grained keys", () => {
  assert.equal(toTaskStatusGroup("planned"), "pending");
  assert.equal(toTaskStatusGroup("verifying"), "executing");
  assert.equal(toTaskStatusGroup("paused"), "paused");
  assert.equal(toTaskStatusGroup("planning"), "planning");
  assert.equal(toTaskStatusGroup("timed_out"), "failed");
});

test("main tab matching follows the upstream rules", () => {
  assert.equal(taskMatchesStatusTab("planning", "todo"), true);
  assert.equal(taskMatchesStatusTab("completed", "todo"), false);
  assert.equal(taskMatchesStatusTab("awaiting_close", "pending"), true);
  assert.equal(taskMatchesStatusTab("paused", "pending"), true);
  assert.equal(taskMatchesStatusTab("inbox", "pending"), false);
  assert.equal(taskMatchesStatusTab("executing", "pending"), false);
  assert.equal(taskMatchesStatusTab("executing", "running"), true);
  assert.equal(taskMatchesStatusTab("anything", null), true);
});

test("badge and tag classes map from the unified status", () => {
  assert.equal(taskStatusBadgeClass("executing"), "task-status-progress");
  assert.equal(taskStatusBadgeClass("completed"), "task-status-completed");
  assert.equal(taskStatusBadgeClass("failed"), "task-status-failed");
  assert.equal(taskStatusBadgeClass("queued"), "task-status-pending");
  assert.equal(taskStatusTagClass("running"), "tag--executing");
  assert.equal(taskStatusTagClass("cancelled"), "tag--canceled");
  assert.equal(taskStatusTagClass("unknown-thing"), "tag--pending");
});

test("execution progress never fakes 100% outside completed", () => {
  const running = computeTaskExecutionProgress({
    status: "running",
    subtasks: [{ status: "completed" }, { status: "running" }, { status: "pending" }],
  });
  assert.equal(running.progress, 33);
  assert.equal(running.showPercent, true);
  assert.equal(running.label, "执行中");

  const queued = computeTaskExecutionProgress({ status: "queued", progress: 80 });
  assert.equal(queued.progress, null);
  assert.equal(queued.showPercent, false);
  assert.equal(queued.label, "规划已完成，等待执行");

  const planning = computeTaskExecutionProgress({ status: "planning", progress: 50 });
  assert.equal(planning.progress, null);
  assert.equal(planning.showPercent, false);

  const completed = computeTaskExecutionProgress({ status: "completed" });
  assert.equal(completed.progress, 100);
  assert.equal(completed.showPercent, true);
});

test("cancelled keeps only real progress, otherwise shows nothing", () => {
  const bare = computeTaskExecutionProgress({ status: "cancelled" });
  assert.equal(bare.progress, null);
  assert.equal(bare.showPercent, false);
  assert.equal(bare.label, "已取消");

  const partial = computeTaskExecutionProgress({ status: "cancelled", progress: 40 });
  assert.equal(partial.progress, 40);
  assert.equal(partial.showPercent, true);
});

test("failed without subtasks and without progress shows 0 without percent", () => {
  const failed = computeTaskExecutionProgress({ status: "failed" });
  assert.equal(failed.progress, 0);
  assert.equal(failed.showPercent, false);
  assert.equal(failed.label, "异常");
});

test("Trail host statuses translate into the upstream vocabulary", () => {
  assert.equal(fromTrailStatus("proposed"), "pending");
  assert.equal(fromTrailStatus("pending_approval"), "waiting_confirmation");
  assert.equal(fromTrailStatus("approved"), "queued");
  assert.equal(fromTrailStatus("rejected"), "cancelled");
  assert.equal(fromTrailStatus("executing"), "running");
  assert.equal(fromTrailStatus("completed"), "completed");
  assert.equal(fromTrailStatus("failed"), "failed");
  // Unknown statuses pass through untouched so detection still works.
  assert.equal(fromTrailStatus("planning"), "planning");
});

test("Trail 7-state tasks land on the expected unified labels", () => {
  const labels = {
    proposed: "待处理",
    pending_approval: "待确认",
    approved: "待执行",
    rejected: "已取消",
    executing: "执行中",
    completed: "已完成",
    failed: "异常",
  };
  for (const [host, expected] of Object.entries(labels)) {
    assert.equal(formatUnifiedStatusZh(fromTrailStatus(host)), expected, host);
  }
});
