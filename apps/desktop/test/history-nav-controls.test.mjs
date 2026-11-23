import { readAppSource } from "./helpers/source-contracts.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { loadStyles } from "./helpers/styles.mjs";

const controlsSource = await readFile(
  new URL("../src/components/NavHistoryControls.tsx", import.meta.url),
  "utf8",
);
const topbarSource = await readFile(
  new URL("../src/components/ConversationTopbar.tsx", import.meta.url),
  "utf8",
);
const appSource = await readAppSource();
const globalStyles = await loadStyles();

const LOCALES = [
  "de",
  "en",
  "es",
  "fr",
  "ko",
  "pt-BR",
  "tr",
  "zh-CN",
  "zh-TW",
];

test("history controls track the live stack position", () => {
  /* `canNavBack` / `canNavForward` are plain functions with a stable
     identity, so a selector on them would never repaint the buttons. */
  assert.match(
    controlsSource,
    /const navIndex = useAppStore\(\(state\) => state\.navIndex\);/,
  );
  assert.match(
    controlsSource,
    /const navLength = useAppStore\(\(state\) => state\.navStack\.length\);/,
  );
  assert.doesNotMatch(controlsSource, /useAppStore\(\(state\) => state\.canNav/);
  assert.match(controlsSource, /const canBack = navIndex > 0;/);
  assert.match(controlsSource, /const canForward = navIndex < navLength - 1;/);
});

test("back and forward buttons own one stack direction each", () => {
  assert.match(controlsSource, /data-nav="nav-back"/);
  assert.match(controlsSource, /disabled=\{!canBack\}/);
  assert.match(controlsSource, /onClick=\{navBack\}/);
  assert.match(controlsSource, /ariaLabel=\{t\("nav\.back"\)\}/);
  assert.match(controlsSource, /<IconArrowLeft size=\{15\} \/>/);

  assert.match(controlsSource, /data-nav="nav-forward"/);
  assert.match(controlsSource, /disabled=\{!canForward\}/);
  assert.match(controlsSource, /onClick=\{navForward\}/);
  assert.match(controlsSource, /ariaLabel=\{t\("nav\.forward"\)\}/);
  assert.match(controlsSource, /<IconArrowRight size=\{15\} \/>/);
});

test("history tooltips keep the keyboard shortcut visible", () => {
  assert.match(controlsSource, /actionTooltip\("navigateBack", "nav\.back"\)/);
  assert.match(
    controlsSource,
    /actionTooltip\("navigateForward", "nav\.forward"\)/,
  );
  assert.match(controlsSource, /KEYBOARD_SHORTCUTS\.find/);
  assert.match(controlsSource, /keybindingDisplayParts/);
  assert.match(
    controlsSource,
    /t\("nav\.actionWithShortcut", \{ action: label, shortcut: display \}\)/,
  );
});

test("both titlebar surfaces mount the pair", () => {
  /* The route titlebar renders the pair for every non-chat page, so the
     left slot is no longer gated on a collapsed sidebar. */
  assert.match(
    appSource,
    /className="main-titlebar-left no-drag">\s*<NavHistoryControls \/>/,
  );
  assert.doesNotMatch(
    appSource,
    /\{sidebarCollapsed && \(\s*<div className="main-titlebar-left/,
  );
  /* The chat surface mounts the same pair right after the sidebar lead slot. */
  assert.match(
    topbarSource,
    /<\/TooltipButton>\s*<\/div>\s*<NavHistoryControls \/>\s*\{scheduledSession/,
  );
});

test("history controls reuse chrome-control geometry with a disabled state", () => {
  assert.match(globalStyles, /\.history-nav \{\s*display: flex;/);
  assert.match(
    globalStyles,
    /\.history-nav \.title-nav-btn,\s*\n\s*\.work-panel-new-tab,/,
  );
  assert.match(globalStyles, /\.history-nav \.title-nav-btn:hover:not\(:disabled\),/);
  assert.match(
    globalStyles,
    /\.history-nav \.title-nav-btn:disabled,[\s\S]{0,200}opacity: 0\.4;/,
  );
});

test("every locale names back and forward", async () => {
  for (const locale of LOCALES) {
    const source = await readFile(
      new URL(
        `../../../packages/i18n/src/locales/${locale}/index.ts`,
        import.meta.url,
      ),
      "utf8",
    );
    assert.match(
      source,
      /^\s{4}"?(back)"?: /m,
      `${locale}: nav.back is missing`,
    );
    assert.match(
      source,
      /^\s{4}"?(forward)"?: /m,
      `${locale}: nav.forward is missing`,
    );
  }
});

test("the IA spec documents the pointer pair on both titlebar surfaces", async () => {
  for (const path of [
    "../../../docs/spec/04-ux/01-ui-ia.md",
    "../../../docs/zh-CN/spec/04-ux/01-ui-ia.md",
  ]) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.match(source, /main titlebar|主标题栏/);
    assert.match(source, /conversation topbar|对话顶部栏/);
  }
});
