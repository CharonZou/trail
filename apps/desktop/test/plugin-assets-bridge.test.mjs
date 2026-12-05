import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readMainModuleSync } from "./helpers/source-contracts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const desktopRoot = join(here, "..");
const runtimeSource = readMainModuleSync("plugin-runtime.ts");
const servicesSource = readMainModuleSync("services/plugin-services.ts");
const hostProcessSource = readFileSync(
  join(desktopRoot, "electron/main/plugin-host-process.mjs"),
  "utf8",
);

/** The services `assets` block sits between `usage` and `complete`. */
function assetServicesBlock(source) {
  const start = source.indexOf("assets: {");
  assert.ok(start >= 0, "assets service block present");
  const end = source.indexOf("\n    complete:", start);
  assert.ok(end > start, "assets service block closes before complete");
  return source.slice(start, end);
}

/** A methods block lives between its set declaration and its closing `]);`. */
function readMethodsBlock(source, setName) {
  const start = source.indexOf(setName);
  assert.ok(start >= 0, `${setName} declared`);
  const end = source.indexOf("]);", start);
  assert.ok(end > start, `${setName} closes`);
  return source.slice(start, end);
}

const ASSET_LIST_METHODS = [
  "assets.listProfiles",
  "assets.listAffects",
  "assets.listExperiences",
  "assets.listJournals",
  "assets.listBenchmarks",
];

test("assets.summary is allowlisted and gated behind the assets.read permission", () => {
  assert.match(runtimeSource, /"assets\.summary"/);
  assert.match(runtimeSource, /this\.assertPermission\(loaded, "assets\.read"\)/);
  assert.match(runtimeSource, /this\.services\.assets\?\.summary/);
});

test("the panel bridge forwards assets.summary to the same host-call dispatch", () => {
  assert.match(runtimeSource, /case "assets\.summary":/);
  assert.match(
    runtimeSource,
    /dispatchHostCall\(loaded, "assets\.summary", \[\]\)/,
  );
});

test("the host-process bridge exposes pi.assets.summary over the same channel", () => {
  assert.match(
    hostProcessSource,
    /assets:\s*\{\s*summary:\s*\(\)\s*=>\s*call\("assets\.summary"\)/,
  );
});

test("services read skills, subagents and memory through existing host RPCs", () => {
  assert.match(servicesSource, /"skills\.list"/);
  assert.match(servicesSource, /"agents\.list"/);
  assert.match(servicesSource, /"project\.memory\.get"/);
});

test("asset summaries strip bodies, paths, scope and internal state", () => {
  const block = assetServicesBlock(servicesSource);
  // Output objects must not copy record-owned keys that carry body, local
  // path, scope or internal state. The `path: workspacePath` argument to the
  // memory RPC is a host lookup input, not a summary field, so it is allowed.
  for (const leaked of [
    /projectPath:/,
    /scope:/,
    /sizeBytes:/,
    /content:/,
    /body:/,
    /tools:/,
    /createdAt:/,
    /updatedAt:/,
  ]) {
    assert.doesNotMatch(block, leaked, `summary must not expose ${leaked}`);
  }
  assert.doesNotMatch(block, /skill\.path|agent\.path|entry\.path/, "record paths are not copied");
  const memoryMap = block.slice(block.indexOf("memories"));
  assert.match(memoryMap, /id: entry\.id/);
  assert.match(memoryMap, /title: entry\.title/);
});

test("asset list allowlist holds the five read-only directory methods", () => {
  const block = readMethodsBlock(runtimeSource, "ASSET_READ_METHODS");
  for (const method of ASSET_LIST_METHODS) {
    assert.match(block, new RegExp(`"${method}"`), `${method} allowlisted`);
  }
  // No mutation method reaches the asset read allowlist.
  for (const mutation of [
    "assets.createProfile",
    "assets.updateProfile",
    "assets.deleteProfile",
    "assets.createExperience",
    "assets.deleteBenchmark",
  ]) {
    assert.doesNotMatch(block, new RegExp(mutation.replace(/^assets\./, "")), `${mutation} stays out`);
  }
});

test("asset list calls gate assets.read and forward through the services list", () => {
  assert.match(runtimeSource, /this\.services\.assets\?\.list/);
  assert.match(runtimeSource, /dispatchAssets\(/);
});

test("both panel bridge and broker route asset list calls through dispatcher", () => {
  assert.match(runtimeSource, /channel\.startsWith\("assets\."\) && channel !== "assets\.summary"/);
  assert.match(runtimeSource, /api\.startsWith\("assets\."\) && api !== "assets\.summary"/);
  assert.match(runtimeSource, /dispatchAssets\(loaded, channel, payload \?\? \{\}\)/);
  assert.match(runtimeSource, /dispatchAssets\(loaded, api, params\)/);
});

test("services forward asset list methods to host-core unchanged", () => {
  const block = assetServicesBlock(servicesSource);
  assert.match(block, /list:\s*async/);
  assert.match(block, /host\.call\(method, \{ \.\.\.input, pluginId \}\)/);
});
