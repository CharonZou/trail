import assert from "node:assert/strict";
import { register } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(join(here, "helpers/ts-import-hooks.mjs")));
const { automationSuccessRate, buildOrchestrationSources, buildOrchestrationTrend } = await import(
  "../src/features/orchestration/dashboard-model.ts"
);
const { consumeOrchestrationCreate, peekOrchestrationCreate, requestOrchestrationCreate } = await import(
  "../src/features/orchestration/orchestration-intent.ts"
);

const now = new Date(2026, 11, 3, 12, 0, 0);
const at = (day, hour = 12) => new Date(2026, 11, day, hour).toISOString();
const task = (id, status, createdAt, updatedAt, source = "manual", roleCode = "") => ({
  id, status, createdAt, updatedAt, source, roleCode,
  title: id, description: "", riskLevel: "low", assignedTo: "",
});

test("home trend uses seven local days and ignores out-of-window task timestamps", () => {
  const tasks = [
    task("old", "proposed", new Date(2026, 10, 20, 12).toISOString(), new Date(2026, 10, 20, 12).toISOString()),
    task("new", "proposed", at(3), at(3)),
    task("done", "completed", at(2), at(3)),
    task("failed", "failed", at(2), at(2)),
    task("finished-before", "completed", at(1), at(1)),
  ];
  const trend = buildOrchestrationTrend(tasks, now, "en-US");
  assert.equal(trend.length, 7);
  assert.deepEqual(trend.at(-1), { key: "2026-12-03", label: "12/03", created: 1, completed: 1, failed: 0 });
  assert.equal(trend.at(-2).failed, 1);
  assert.equal(trend.reduce((sum, point) => sum + point.created, 0), 4);
});

test("home source and automation rates are derived from real records", () => {
  const sources = buildOrchestrationSources([
    task("manual", "proposed", at(3), at(3)),
    task("workflow", "proposed", at(3), at(3), "workflow"),
    task("agent", "proposed", at(3), at(3), "manual", "researcher"),
  ]);
  assert.deepEqual(sources, [
    { id: "manual", count: 1 },
    { id: "automation", count: 1 },
    { id: "agent", count: 1 },
  ]);
  const run = (id, status) => ({ id, automationId: "a", status, createdAt: at(3), startedAt: null, finishedAt: null, resultJson: null, errorMessage: "" });
  assert.equal(automationSuccessRate([]), null);
  assert.equal(automationSuccessRate([run("1", "completed"), run("2", "failed"), run("3", "succeeded"), run("4", "running")]), 50);
});

test("quick-create intent is consumed once by the matching Trail page", () => {
  requestOrchestrationCreate("bots");
  assert.equal(peekOrchestrationCreate("bots"), true);
  assert.equal(peekOrchestrationCreate("tasks"), false);
  assert.equal(consumeOrchestrationCreate("tasks"), false);
  assert.equal(consumeOrchestrationCreate("bots"), true);
  assert.equal(consumeOrchestrationCreate("bots"), false);
});
