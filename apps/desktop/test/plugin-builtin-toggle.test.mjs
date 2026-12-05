import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (relative) => readFileSync(join(here, "..", relative), "utf8");
const readRepo = (relative) => readFileSync(join(here, "../../..", relative), "utf8");

test("an installed plugin can be marked built-in or uninstalled", () => {
  const panel = read("src/features/plugins/InstalledPluginsPanel.tsx");
  assert.match(panel, /setLocalBuiltin\(\s*plugin\.id,/);
  assert.match(panel, /t\("plugins\.markBuiltin"\)/);
  assert.match(panel, /t\("plugins\.unmarkBuiltin"\)/);
  // A marked plugin is disable-only; the remove action follows the same rule
  // as a bundled one instead of offering an action the host refuses.
  assert.match(panel, /plugin\.bundled \|\| plugin\.localBuiltin \? null :/);
  assert.match(panel, /plugin\.bundled \|\| plugin\.localBuiltin \?/);
});

test("the built-in mark is wired through api, IPC and the host contract", () => {
  assert.match(read("src/lib/api.ts"), /setPluginLocalBuiltin: \(id: string, enabled: boolean\)/);
  assert.match(
    read("electron/main/ipc/plugin-ipc.ts"),
    /IPC\.invoke\.pluginSetLocalBuiltin[\s\S]*plugins\.setLocalBuiltin/,
  );
  assert.match(readRepo("packages/shared/src/protocol.ts"), /pluginSetLocalBuiltin:/);
  assert.match(readRepo("packages/shared/src/types/plugins.ts"), /localBuiltin\?: boolean/);
});

test("the host refuses removal while the mark stands", () => {
  const registry = readRepo("crates/host-core/src/plugins/registry.rs");
  assert.match(registry, /pub fn set_local_builtin/);
  assert.match(registry, /local_builtin == Some\(true\)/);
  const rpc = readRepo("crates/host-core/src/rpc/mod.rs");
  assert.match(rpc, /"plugins\.setLocalBuiltin"/);
});
