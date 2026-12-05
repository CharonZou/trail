import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { register } from "node:module";
import test from "node:test";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));

const { startShellGateway } = await import("../electron/main/shell-gateway.ts");
const preloadSource = readFileSync(
  new URL("../electron/preload/plugin-panel.ts", import.meta.url),
  "utf8",
);
const appShellSource = readFileSync(
  new URL("../src/features/app/AppShell.tsx", import.meta.url),
  "utf8",
);
const uiIpcSource = readFileSync(
  new URL("../electron/main/ipc/plugin-ui-ipc.ts", import.meta.url),
  "utf8",
);

function bundleFixture(html) {
  const root = mkdtempSync(join(tmpdir(), "trail-shell-gateway-"));
  writeFileSync(join(root, "index.html"), html, "utf8");
  return root;
}

async function readEntry(gateway) {
  const response = await fetch(`${gateway.baseUrl}/index.html`);
  assert.equal(response.status, 200);
  return response.text();
}

test("a shell entry document carries the host exit control", async () => {
  const root = bundleFixture(
    "<html><head><title>Upstream</title></head><body><div id=app></div></body></html>",
  );
  const gateway = await startShellGateway({
    root,
    entryRoute: "/chat",
    productName: "编排模式",
    exitLabel: "退出编排模式",
  });
  try {
    const html = await readEntry(gateway);

    // The control is host-injected: the bundle itself is never edited.
    assert.match(html, /id="trail-shell-exit"/);
    assert.match(html, /退出编排模式/);
    assert.match(html, /__PI_SHELL_EXIT__/);
    // The route and product name still ride along in the same preamble.
    assert.match(html, /__TRAIL_SHELL_ROUTE__/);
    assert.match(html, /document\.title="编排模式"/);
    // The upstream markup is preserved verbatim.
    assert.match(html, /<div id=app><\/div>/);
  } finally {
    gateway.stop();
    rmSync(root, { recursive: true, force: true });
  }
});

test("an ordinary view entry has no exit control", async () => {
  const root = bundleFixture("<html><head></head><body></body></html>");
  const gateway = await startShellGateway({ root });
  try {
    const html = await readEntry(gateway);
    assert.doesNotMatch(html, /trail-shell-exit/);
    assert.doesNotMatch(html, /__PI_SHELL_EXIT__/);
  } finally {
    gateway.stop();
    rmSync(root, { recursive: true, force: true });
  }
});

test("the exit request is bridged from the page through main to the renderer", () => {
  // The page only sees a plain function, never IPC.
  assert.match(
    preloadSource,
    /exposeInMainWorld\("__PI_SHELL_EXIT__", \(\) =>\s*ipcRenderer\.invoke\(PLUGIN_PANEL_SHELL_EXIT_CHANNEL\)/,
  );

  // Main relays it: it does not close the view itself, because the renderer
  // owns the surface state.
  assert.match(
    uiIpcSource,
    /handle\(PLUGIN_PANEL_SHELL_EXIT_CHANNEL,[\s\S]*?contents\.send\(IPC\.event\.shellExit/,
  );

  // The renderer closes the view and restores the default surface.
  assert.match(
    appShellSource,
    /api\.onShellExit\(\(\) => \{[\s\S]*?pluginViewClose[\s\S]*?setWorkbench\(DEFAULT_WORKBENCH\)/,
  );
  assert.match(appShellSource, /state\.setPage\("chat"\)/);
});
