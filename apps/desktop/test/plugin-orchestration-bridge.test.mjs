import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readMainModuleSync } from "./helpers/source-contracts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const desktopRoot = join(here, "..");
const repoRoot = join(desktopRoot, "..", "..");
const runtimeSource = readMainModuleSync("plugin-runtime.ts");
const servicesSource = readMainModuleSync("services/plugin-services.ts");
const sdkSource = readFileSync(
  join(repoRoot, "packages/plugin-sdk/src/index.ts"),
  "utf8",
);
// The orchestration bridge keeps its conformance fixture out of the shipped
// plugins directory: 1.0.6 ships only the native mode, and this view exists to
// prove the plugin-facing bridge contract.
const demoRoot = join(desktopRoot, "test/fixtures/plugins/workbench-demo");
const demoView = readFileSync(join(demoRoot, "views/index.html"), "utf8");
const demoManifest = JSON.parse(
  readFileSync(join(demoRoot, "manifest.json"), "utf8"),
);

/** A methods block lives between its set declaration and its closing `]);`. */
function readMethodsBlock(source, setName) {
  const start = source.indexOf(setName);
  assert.ok(start >= 0, `${setName} declared`);
  const end = source.indexOf("]);", start);
  assert.ok(end > start, `${setName} closes`);
  return source.slice(start, end);
}

const READ_METHODS = [
  "orchestration.listRoles",
  "orchestration.listDepartments",
  "orchestration.listTasks",
  "orchestration.listApprovals",
  "orchestration.listWorkflows",
  "orchestration.listWorkflowRuns",
  "orchestration.listAutomations",
  "orchestration.listAutomationRuns",
];
const WRITE_METHODS = [
  "orchestration.createRole",
  "orchestration.updateRole",
  "orchestration.deleteRole",
  "orchestration.createDepartment",
  "orchestration.updateDepartment",
  "orchestration.deleteDepartment",
  "orchestration.createTask",
  "orchestration.updateTask",
  "orchestration.deleteTask",
  "orchestration.createApproval",
  "orchestration.decideApproval",
  "orchestration.escalateApproval",
  "orchestration.createWorkflow",
  "orchestration.updateWorkflow",
  "orchestration.deleteWorkflow",
  "orchestration.createWorkflowRun",
  "orchestration.createAutomation",
  "orchestration.updateAutomation",
  "orchestration.deleteAutomation",
  "orchestration.createAutomationRun",
];

test("both orchestration permissions are registered in the SDK", () => {
  assert.match(sdkSource, /"orchestration\.read"/);
  assert.match(sdkSource, /"orchestration\.write"/);
});

test("read allowlist holds the list methods and no write methods", () => {
  const block = readMethodsBlock(runtimeSource, "ORCHESTRATION_READ_METHODS");
  for (const method of READ_METHODS) {
    assert.match(block, new RegExp(`"${method}"`), `${method} allowlisted`);
  }
  for (const method of WRITE_METHODS) {
    assert.doesNotMatch(block, new RegExp(method.replace(/^orchestration\./, "")), `${method} stays out of read allowlist`);
  }
});

test("write allowlist holds the create/update/delete/decide methods", () => {
  const block = readMethodsBlock(runtimeSource, "ORCHESTRATION_WRITE_METHODS");
  for (const method of WRITE_METHODS) {
    assert.match(block, new RegExp(`"${method}"`), `${method} write-allowlisted`);
  }
  for (const method of READ_METHODS) {
    assert.doesNotMatch(block, new RegExp(method.replace(/^orchestration\./, "")), `${method} stays out of write allowlist`);
  }
});

test("channel read methods gate the read allowlist and channel write methods gate the write allowlist", () => {
  const readBlock = readMethodsBlock(runtimeSource, "ORCHESTRATION_READ_METHODS");
  const writeBlock = readMethodsBlock(runtimeSource, "ORCHESTRATION_WRITE_METHODS");
  for (const method of ["orchestration.listChannels", "orchestration.listChannelRuns"]) {
    assert.match(readBlock, new RegExp(`"${method}"`), `${method} read-allowlisted`);
    assert.doesNotMatch(writeBlock, new RegExp(method.replace(/^orchestration\./, "")), `${method} stays out of write allowlist`);
  }
  for (const method of [
    "orchestration.createChannel",
    "orchestration.updateChannel",
    "orchestration.deleteChannel",
    "orchestration.createChannelRun",
  ]) {
    assert.match(writeBlock, new RegExp(`"${method}"`), `${method} write-allowlisted`);
    assert.doesNotMatch(readBlock, new RegExp(method.replace(/^orchestration\./, "")), `${method} stays out of read allowlist`);
  }
  assert.match(demoView, /"orchestration\.listChannels"/, "demo view reads channels");
  assert.match(demoView, /"orchestration\.listChannelRuns"/, "demo view reads channel runs");
});

test("read calls gate orchestration.read and write calls gate orchestration.write", () => {
  assert.match(runtimeSource, /permission: "orchestration\.read"/);
  assert.match(runtimeSource, /permission: "orchestration\.write"/);
  assert.match(runtimeSource, /this\.assertPermission\(loaded, scope\.permission\)/);
  assert.match(runtimeSource, /this\.services\.orchestration\?\.list/);
  assert.match(runtimeSource, /this\.services\.orchestration\?\.write/);
});

test("both panel bridge and broker route orchestration calls through the dispatcher", () => {
  assert.match(runtimeSource, /channel\.startsWith\("orchestration\."\)/);
  assert.match(runtimeSource, /api\.startsWith\("orchestration\."\)/);
  assert.match(runtimeSource, /dispatchOrchestration\(loaded, channel, payload \?\? \{\}\)/);
  assert.match(runtimeSource, /dispatchOrchestration\(loaded, api, params\)/);
});

test("services forward both list and write methods to host-core unchanged", () => {
  assert.match(servicesSource, /orchestration:\s*\{\s*list:/);
  assert.match(servicesSource, /write:\s*async/);
  assert.match(servicesSource, /host\.call\(method, \{ \.\.\.input, pluginId \}\)/);
});

test("demo workbench reads the orchestration list channels over the bridge", () => {
  for (const channel of READ_METHODS) {
    assert.match(demoView, new RegExp(`"${channel}"`), `${channel} called by demo view`);
  }
});

test("demo workbench declares the orchestration.read and write permissions", () => {
  assert.ok(demoManifest.permissions.includes("orchestration.read"));
  assert.ok(demoManifest.permissions.includes("orchestration.write"));
});

test("demo governance surface reads usage facts over the usage.read bridge", () => {
  assert.ok(demoManifest.permissions.includes("usage.read"));
  assert.match(demoView, /"usage\.listTurns"/, "demo view reads usage turns");
});

test("demo workbench submits every create channel over the write bridge", () => {
  for (const channel of [
    "orchestration.createRole",
    "orchestration.createDepartment",
    "orchestration.createTask",
    "orchestration.createApproval",
    "orchestration.createWorkflow",
    "orchestration.createAutomation",
    "orchestration.createChannel",
  ]) {
    assert.match(demoView, new RegExp(`"${channel}"`), `${channel} called by demo view`);
  }
  assert.match(demoView, /invokeWrite\(/);
  assert.match(demoView, /bindForms\(/);
});

test("demo workbench edits every writable domain over the update bridge", () => {
  for (const channel of [
    "orchestration.updateRole",
    "orchestration.updateDepartment",
    "orchestration.updateTask",
    "orchestration.updateWorkflow",
    "orchestration.updateAutomation",
    "orchestration.updateChannel",
  ]) {
    assert.match(demoView, new RegExp(`"${channel}"`), `${channel} wired in demo view`);
  }
  assert.match(demoView, /startEdit\(/, "edit mode backfills the form");
  assert.match(demoView, /data-cancel-edit/, "edit mode can be cancelled");
  assert.match(demoView, /dataset\.editKey/, "edit mode carries the row key");
});

test("demo workbench resolves its default route from the piViewOpen location query", () => {
  assert.match(demoView, /new URLSearchParams\(window\.location\.search\)\.get\("piViewOpen"\)/);
  assert.match(demoView, /knownRoutes\.indexOf\(requested\)/);
  assert.match(demoView, /return "console"/);
});

test("declared defaultRoute matches one of the view's own routes", () => {
  const routes = [...demoView.matchAll(/data-route="([^"]+)"/g)].map((m) => m[1]);
  const route = demoManifest.contributes.workbenches[0].defaultRoute;
  assert.ok(route, "defaultRoute declared");
  assert.ok(routes.includes(route), `defaultRoute ${route} is a known view route`);
});
