import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(join(here, "helpers/ts-import-hooks.mjs")));

const read = (relative) => readFileSync(join(here, "..", relative), "utf8");
const readRepo = (relative) => readFileSync(join(here, "../../..", relative), "utf8");

function plugin(overrides) {
  return {
    id: "pi.shell-orchestration",
    name: "编排模式",
    version: "0.2.0-demo",
    enabled: true,
    source: "builtin",
    bundled: true,
    status: "ready",
    permissions: ["ui.view"],
    description: "Trail 原生编排模式",
    author: "Trail",
    ...overrides,
  };
}

test("bundled modes become marketplace cards from the installed record", async () => {
  const { builtinModeCards, isBuiltinModeId } = await import(
    "../src/features/plugins/builtin-modes.ts"
  );
  const cards = builtinModeCards([plugin()]);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].id, "pi.shell-orchestration");
  assert.equal(cards[0].latestVersion, "0.2.0-demo");
  assert.equal(cards[0].installed, true);
  assert.equal(cards[0].installable, false);
  assert.deepEqual(cards[0].permissionSummary, ["ui.view"]);
  assert.equal(isBuiltinModeId("pi.shell-orchestration"), true);
  assert.equal(isBuiltinModeId("market.other"), false);
});

test("an absent bundled mode is not invented", async () => {
  const { builtinModeCards } = await import("../src/features/plugins/builtin-modes.ts");
  assert.deepEqual(builtinModeCards([]), []);
});

test("marketplace prepends built-in modes and enters instead of downloading", () => {
  const hook = read("src/features/plugins/usePluginsPage.ts");
  assert.match(hook, /builtinModeCards\(plugins\)/);
  assert.match(hook, /return \[\.\.\.builtin, \.\.\.remote\]/);
  assert.match(hook, /await api\.enablePlugin\(id\)/);
  assert.match(hook, /const enterBuiltinMode = \(id: string\)/);
  assert.match(hook, /setPage\("orchestration"\)/);

  const panel = read("src/features/plugins/MarketplacePanel.tsx");
  assert.match(panel, /isBuiltinModeId\(item\.id\)/);
  assert.match(panel, /t\("plugins\.builtinMode"\)/);
  assert.match(panel, /enterBuiltinMode\(item\.id\)/);
  assert.match(panel, /t\("plugins\.enterModeLabel"\)/);
  assert.match(panel, /<PluginMark/);
});

test("bundled modes carry brand art instead of a monogram", () => {
  const art = read("src/features/plugins/builtin-mode-art.ts");
  assert.match(art, /orchestration-mode\.png/);
  assert.match(art, /"pi\.shell-orchestration": orchestrationModeArt/);
  const mark = read("src/features/plugins/PluginMark.tsx");
  assert.match(mark, /builtinModeArt\(id\)/);
  const png = readFileSync(join(here, "..", "src/assets/workbench/orchestration-mode.png"));
  assert.ok(png.length > 1024, "logo asset is present");
  assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
});

test("built-in mode strings are localized", () => {
  const en = readRepo("packages/i18n/src/locales/en/index.ts");
  assert.match(en, /builtinMode: "Built-in mode"/);
  const zh = readRepo("packages/i18n/src/locales/zh-CN/index.ts");
  assert.match(zh, /builtinMode: "内置模式"/);
  for (const locale of ["de", "es", "fr", "ko", "pt-BR", "tr", "zh-TW"]) {
    const source = readRepo(`packages/i18n/src/locales/${locale}/index.ts`);
    assert.match(source, /enterModeLabel/, `${locale} carries the builtin mode keys`);
  }
});
