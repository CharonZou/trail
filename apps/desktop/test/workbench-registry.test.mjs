import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_WORKBENCH,
  BUILTIN_WORKBENCHES,
  findWorkbench,
  isOrchestrationWorkbench,
  mergeWorkbenches,
  resolveWorkbenchRef,
  workbenchRemoval,
} from "../src/features/workbench/workbench-registry.ts";

function pluginWorkbench(overrides = {}) {
  return {
    pluginId: "acme.orchestration",
    workbenchId: "main",
    ref: "acme.orchestration/main",
    title: "Orchestration",
    pluginName: "Acme",
    order: 20,
    entry: "views/index.html",
    capabilities: [],
    ...overrides,
  };
}

test("the default workbench is the built-in normal home surface", () => {
  assert.equal(DEFAULT_WORKBENCH, "normal");
  const entries = mergeWorkbenches([]);
  assert.equal(entries[0]?.ref, DEFAULT_WORKBENCH);
  assert.equal(entries[0]?.builtin, true);
  assert.equal(BUILTIN_WORKBENCHES.length, 1);
});

test("merge keeps built-in surfaces and appends plugin workbenches", () => {
  const entries = mergeWorkbenches([pluginWorkbench()]);
  assert.equal(entries.length, 2);
  const normal = entries.find((entry) => entry.ref === "normal");
  const plugin = entries.find((entry) => entry.ref === "acme.orchestration/main");
  assert.ok(normal);
  assert.ok(plugin);
  assert.equal(plugin?.title, "Orchestration");
  assert.equal(plugin?.pluginId, "acme.orchestration");
  assert.equal(plugin?.workbenchId, "main");
  assert.equal(plugin?.builtin, false);
});

test("entries are ordered by declared order, then ref", () => {
  const entries = mergeWorkbenches([
    pluginWorkbench({ ref: "b/main", workbenchId: "main", order: 30 }),
    pluginWorkbench({ ref: "a/main", workbenchId: "main", order: 10 }),
  ]);
  const refs = entries.map((entry) => entry.ref);
  assert.deepEqual(refs, ["normal", "a/main", "b/main"]);
});

test("resolveWorkbenchRef returns a known ref unchanged", () => {
  const entries = mergeWorkbenches([pluginWorkbench()]);
  assert.equal(resolveWorkbenchRef("normal", entries), "normal");
  assert.equal(
    resolveWorkbenchRef("acme.orchestration/main", entries),
    "acme.orchestration/main",
  );
});

test("resolveWorkbenchRef falls back to default on unknown or bad input", () => {
  const entries = mergeWorkbenches([pluginWorkbench()]);
  assert.equal(resolveWorkbenchRef(undefined, entries), DEFAULT_WORKBENCH);
  assert.equal(resolveWorkbenchRef(null, entries), DEFAULT_WORKBENCH);
  assert.equal(resolveWorkbenchRef(42, entries), DEFAULT_WORKBENCH);
  assert.equal(resolveWorkbenchRef("missing/main", entries), DEFAULT_WORKBENCH);
});

test("findWorkbench hits a known entry and misses otherwise", () => {
  const entries = mergeWorkbenches([pluginWorkbench()]);
  assert.equal(findWorkbench("normal", entries)?.ref, "normal");
  assert.equal(
    findWorkbench("acme.orchestration/main", entries)?.title,
    "Orchestration",
  );
  assert.equal(findWorkbench("nope", entries), undefined);
});

test("plugin entry carries session source, capabilities and default route", () => {
  const entries = mergeWorkbenches([
    pluginWorkbench({
      sessionSource: "orchestration-sessions",
      capabilities: ["orchestration", "approval"],
      defaultRoute: "console",
      description: "End-to-end agent orchestration surface.",
    }),
  ]);
  const plugin = entries.find((entry) => entry.ref === "acme.orchestration/main");
  assert.equal(plugin?.sessionSource, "orchestration-sessions");
  assert.deepEqual(plugin?.capabilities, ["orchestration", "approval"]);
  assert.equal(plugin?.defaultRoute, "console");
  assert.equal(
    plugin?.description,
    "End-to-end agent orchestration surface.",
  );
  const normal = entries.find((entry) => entry.ref === "normal");
  assert.deepEqual(normal?.capabilities, []);
  assert.equal(normal?.description, undefined);
});

test("only the explicit native orchestration contribution activates Trail's native mode", () => {
  const entries = mergeWorkbenches([
    pluginWorkbench({
      pluginId: "pi.shell-orchestration",
      workbenchId: "orchestration",
      ref: "pi.shell-orchestration/orchestration",
      entry: undefined,
      native: true,
    }),
    pluginWorkbench({ shell: true }),
    pluginWorkbench({
      pluginId: "pi.shell-orchestration",
      workbenchId: "legacy",
      ref: "pi.shell-orchestration/legacy",
      shell: true,
    }),
  ]);
  const native = findWorkbench("pi.shell-orchestration/orchestration", entries);
  const hosted = findWorkbench("acme.orchestration/main", entries);
  const legacy = findWorkbench("pi.shell-orchestration/legacy", entries);
  assert.equal(native?.native, true);
  assert.equal(isOrchestrationWorkbench(native), true);
  assert.equal(isOrchestrationWorkbench(hosted), false);
  assert.equal(isOrchestrationWorkbench(legacy), false);
  assert.equal(isOrchestrationWorkbench(undefined), false);
});

test("an installed plugin is uninstalled, a bundled one is disabled", () => {
  // A normal marketplace / dev install really leaves the disk.
  assert.equal(
    workbenchRemoval({ bundled: false, source: "installed" }),
    "uninstall",
  );
  assert.equal(workbenchRemoval({ bundled: false, source: "dev" }), "uninstall");
  // Bundled build plugins cannot be uninstalled (ADR 0241): disable instead.
  assert.equal(
    workbenchRemoval({ bundled: true, source: "builtin" }),
    "disable",
  );
  // A build plugin that predates the bundled flag is still part of the build.
  assert.equal(workbenchRemoval({ source: "builtin" }), "disable");
  // No owning plugin at all (the built-in normal surface) cannot be removed.
  assert.equal(workbenchRemoval(undefined), null);
});
