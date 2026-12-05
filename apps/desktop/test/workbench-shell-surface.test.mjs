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

test("a shell mode covers the window client area, not just the main pane", () => {
  const surface = read("src/features/workbench/WorkbenchSurface.tsx");
  assert.match(surface, /shell\?\: boolean/);
  assert.match(surface, /if \(shell\) \{[\s\S]*?width: window\.innerWidth/);
  // The ordinary docked surface still follows its own measured rect.
  assert.match(surface, /surface\.getBoundingClientRect\(\)/);
  const shell = read("src/features/app/AppShell.tsx");
  assert.match(shell, /title=\{activeWorkbench\.title \?\? activeWorkbench\.ref\}\s*\n\s*shell/);
});

test("both sidebars consume one mode-aware navigation contract", async () => {
  const { workbenchNavigation, isOrchestrationOnlyPage } = await import(
    "../src/features/workbench/workbench-navigation.ts"
  );
  assert.deepEqual(workbenchNavigation(undefined), ["plugins"]);
  assert.deepEqual(workbenchNavigation({ ref: "pi.shell-orchestration/orchestration", native: true }), [
    "orchestration",
    "tasks",
    "workflows",
    "bots",
    "automation",
    "knowledge",
    "assets",
    "apps",
  ]);
  assert.equal(isOrchestrationOnlyPage("tasks"), true);
  assert.equal(isOrchestrationOnlyPage("chat"), false);
  const sidebar = read("src/components/Sidebar.tsx");
  const rail = read("src/components/SidebarRail.tsx");
  assert.match(sidebar, /workbenchNavigation\(activeWorkbench\)/);
  assert.match(rail, /workbenchNavigation\(activeWorkbench\)/);
});

test("the extensions page keeps its own layout, with no mode strip", () => {
  const pluginsPage = read("src/pages/PluginsPage.tsx");
  assert.equal(pluginsPage.includes("plugins-mode-strip"), false);
});
