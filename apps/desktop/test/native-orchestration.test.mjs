import assert from "node:assert/strict";
import { register } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(join(here, "helpers/ts-import-hooks.mjs")));
const { ORCHESTRATION_RENDERER_METHODS, readOrchestrationRequest } = await import(
  "../electron/main/ipc/orchestration-ipc.ts"
);

test("native orchestration accepts only explicit domain methods and object params", () => {
  assert.ok(ORCHESTRATION_RENDERER_METHODS.includes("orchestration.listTasks"));
  assert.deepEqual(readOrchestrationRequest({ method: "orchestration.listTasks" }), {
    method: "orchestration.listTasks",
    params: {},
  });
  assert.deepEqual(
    readOrchestrationRequest({ method: "orchestration.updateTask", params: { id: "task-1", status: "completed" } }),
    { method: "orchestration.updateTask", params: { id: "task-1", status: "completed" } },
  );
  for (const input of [
    null,
    [],
    "orchestration.listTasks",
    { method: "orchestration.listTasks", params: [] },
    { method: "orchestration.listTasks", params: "all" },
    { method: "orchestration.getChannelSecret", params: { id: "secret" } },
    { method: "host.request", params: { method: "orchestration.listTasks" } },
  ]) {
    assert.throws(() => readOrchestrationRequest(input));
  }
});

test("native orchestration allow-list excludes credentials and internal maintenance", () => {
  for (const method of ORCHESTRATION_RENDERER_METHODS) {
    assert.doesNotMatch(method, /Secret|sweep|expire|reclaim|heartbeat/i);
  }
  assert.equal(new Set(ORCHESTRATION_RENDERER_METHODS).size, ORCHESTRATION_RENDERER_METHODS.length);
});
