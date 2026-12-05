import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(join(here, "helpers/ts-import-hooks.mjs")));

const read = (relative) =>
  readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

const readRepo = (relative) =>
  readFileSync(join(here, "../../../", relative), "utf8");

function session(overrides) {
  return {
    id: "s1",
    title: "Thread",
    messageCount: 1,
    mode: "agent",
    thinkingLevel: "off",
    permissionMode: "inherit",
    updatedAt: "2026-09-11T08:00:00.000Z",
    createdAt: "2026-09-10T08:00:00.000Z",
    ...overrides,
  };
}

test("thread model filters what the ordinary sidebar filters", async () => {
  const { orchestrationThreads } = await import(
    "../src/features/orchestration/orchestration-sidebar-model.ts"
  );
  const sessions = [
    session({ id: "live" }),
    session({ id: "archived" }),
    session({ id: "automation", scheduledRun: true }),
    session({ id: "remote", source: "remote" }),
  ];
  const visible = orchestrationThreads(sessions, { archived: { archived: true } });
  assert.deepEqual(visible.map((item) => item.id), ["live"]);
});

test("groups order by recency, keep the unassigned bucket last and honour the workspace filter", async () => {
  const {
    orchestrationThreadGroups,
    orchestrationWorkspaces,
  } = await import("../src/features/orchestration/orchestration-sidebar-model.ts");
  const sessions = [
    session({ id: "a1", projectPath: "D:/work/alpha", updatedAt: "2026-09-09T08:00:00.000Z" }),
    session({ id: "a2", projectPath: "D:/work/alpha", updatedAt: "2026-09-11T08:00:00.000Z" }),
    session({ id: "b1", projectPath: "D:/work/beta", updatedAt: "2026-09-12T08:00:00.000Z" }),
    session({ id: "loose", updatedAt: "2026-09-13T08:00:00.000Z" }),
  ];
  const workspaces = orchestrationWorkspaces(sessions, { "D:/work/alpha": { name: "Alpha 项目" } });
  assert.deepEqual(workspaces, [
    { value: "D:/work/alpha", label: "Alpha 项目" },
    { value: "D:/work/beta", label: "beta" },
  ]);

  const groups = orchestrationThreadGroups(sessions, {
    projectMeta: { "D:/work/alpha": { name: "Alpha 项目" } },
    unassignedLabel: "默认",
  });
  assert.deepEqual(groups.map((group) => group.label), ["beta", "Alpha 项目", "默认"]);
  assert.deepEqual(groups[1].sessions.map((item) => item.id), ["a2", "a1"]);

  const filtered = orchestrationThreadGroups(sessions, {
    workspace: "D:/work/beta",
    projectMeta: {},
    unassignedLabel: "默认",
  });
  assert.deepEqual(filtered.map((group) => group.key), ["D:/work/beta"]);
});

test("compact date renders the MM-DD column", async () => {
  const { compactThreadDate } = await import(
    "../src/features/orchestration/orchestration-sidebar-model.ts"
  );
  assert.equal(compactThreadDate("2026-09-11T08:00:00.000Z"), "09-11");
  assert.equal(compactThreadDate(undefined), "");
  assert.equal(compactThreadDate("not-a-date"), "");
});

test("orchestration mode swaps in the ported thread sidebar and hides host lists", () => {
  const sidebar = read("src/components/Sidebar.tsx");
  assert.match(sidebar, /import \{ OrchestrationSidebarPanel \} from "\.\.\/features\/orchestration\/OrchestrationSidebarPanel"/);
  assert.match(sidebar, /\{orchestrationMode \? <OrchestrationSidebarPanel \/> : null\}/);
  assert.match(sidebar, /\{!orchestrationMode && pinnedSessions\.length > 0 \?/);
  assert.match(sidebar, /\{!orchestrationMode \? \(\n\s*<section\n\s*className="sidebar-standalone-sessions"/);
});

test("the panel reads live Trail data only", () => {
  const panel = read("src/features/orchestration/OrchestrationSidebarPanel.tsx");
  assert.match(panel, /api\.orchestrationListRoles\(\)/);
  assert.match(panel, /api\.orchestrationListDepartments\(\)/);
  assert.match(panel, /state\.refreshSessions/);
  assert.match(panel, /state\.selectSession/);
  assert.match(panel, /data-action="orchestration-exit"/);
  assert.match(panel, /setWorkbench\(DEFAULT_WORKBENCH\)/);
  assert.match(panel, /t\("orchestration\.sidebar\.exitMode"\)/);
  assert.doesNotMatch(panel, /iframe|WebContentsView|EvoFlow-main|evoflox/i);
  const strings = readRepo("packages/i18n/src/locales/en/index.ts");
  assert.match(strings, /allWorkspaces: "All workspaces"/);
  const zh = readRepo("packages/i18n/src/locales/zh-CN/index.ts");
  assert.match(zh, /allWorkspaces: "全部工作空间"/);
  assert.match(zh, /departments: "部门"/);
});
