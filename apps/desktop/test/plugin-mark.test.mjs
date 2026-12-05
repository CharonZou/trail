import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { register } from "node:module";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(join(here, "helpers/ts-import-hooks.mjs")));

const read = (relative) => readFileSync(join(here, "..", relative), "utf8");

test("glyphs follow the plugin's words", async () => {
  const { pluginGlyph } = await import("../src/features/plugins/plugin-mark.ts");
  assert.equal(pluginGlyph("acme.cloudflare-ai", "Cloudflare Workers AI 接入"), "sparkles");
  assert.equal(pluginGlyph("acme.usage", "会话用量"), "chart");
  assert.equal(pluginGlyph("acme.forms", "订阅额度"), "chart");
  assert.equal(pluginGlyph("acme.warden", "Test Warden"), "flask");
  assert.equal(pluginGlyph("acme.notes", "便签"), "note");
  assert.equal(pluginGlyph("acme.video", "视频裁剪"), "video");
  assert.equal(pluginGlyph("acme.mcp", "MCP 连接器"), "plug");
  assert.equal(pluginGlyph("acme.orch", "编排模式"), "workflow");
  assert.equal(pluginGlyph("acme.theme", "主题外观"), "palette");
});

test("a plugin without keywords still gets a stable mark", async () => {
  const { pluginMark } = await import("../src/features/plugins/plugin-mark.ts");
  const a = pluginMark("acme.unknown", "Zephyr");
  const b = pluginMark("acme.unknown", "Zephyr");
  assert.deepEqual(a, b);
  assert.match(a.background, /^linear-gradient\(/);
  assert.notEqual(pluginMark("acme.other", "Zephyr").background, a.background);
});

test("every mark renders through the shared tile", () => {
  const mark = read("src/features/plugins/PluginMark.tsx");
  assert.match(mark, /builtinModeArt\(id\)/);
  assert.match(mark, /pluginMark\(id/);
  assert.match(mark, /plugin-mark-art/);

  const card = read("src/features/plugins/MarketplacePanel.tsx");
  assert.match(card, /<PluginMark/);
  assert.doesNotMatch(card, /monogram\(item\.name\)/);

  const sheet = read("src/features/plugins/PluginDetailSheet.tsx");
  assert.match(sheet, /<PluginMark/);

  const launcher = read("src/components/PluginLauncher.tsx");
  assert.match(launcher, /<PluginMark/);
  assert.doesNotMatch(launcher, /plugin-launcher-monogram" aria-hidden>\s*\{monogram/);
});
