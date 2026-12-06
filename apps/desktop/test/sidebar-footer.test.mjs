import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { loadStyles } from "./helpers/styles.mjs";

const sidebarSource = await readFile(
  new URL("../src/components/Sidebar.tsx", import.meta.url),
  "utf8",
);
const globalStyles = await loadStyles();
const zhLocale = await readFile(
  new URL("../../../packages/i18n/src/locales/zh-CN/index.ts", import.meta.url),
  "utf8",
);
const enLocale = await readFile(
  new URL("../../../packages/i18n/src/locales/en/index.ts", import.meta.url),
  "utf8",
);

test("the sidebar footer shows only the real GitHub account, no fabricated profile menu", () => {
  // The footer has no local profile menu. The account chip renders its name only
  // when a GitHub account is actually connected; otherwise it is an icon placeholder.
  assert.doesNotMatch(sidebarSource, /footer-profile/);
  assert.doesNotMatch(sidebarSource, /profile-menu/);
  assert.doesNotMatch(sidebarSource, /sidebar-profile-menu/);
  assert.doesNotMatch(globalStyles, /\.footer-profile/);
  assert.doesNotMatch(globalStyles, /\.profile-menu/);
  const accountBlock =
    sidebarSource.match(/<button[\s\S]*?footer-account[\s\S]*?<\/button>/)?.[0] ?? "";
  assert.match(accountBlock, /footer-account/);
  assert.match(accountBlock, /settings\?\.githubAccount\?\.connected/);
  for (const locale of [zhLocale, enLocale]) {
    assert.doesNotMatch(locale, /localProfile:/);
    assert.doesNotMatch(locale, /openProfileMenu:/);
  }
});

test("footer exposes settings, scheduled tasks and notifications in one row; extensions sit above the session lists", () => {
  assert.match(sidebarSource, /className="footer-actions"/);
  assert.match(sidebarSource, /data-nav="settings"/);
  // The extensions group renders the active mode's destinations above the
  // session lists, below the brand; the ordinary mode contributes only the
  // extensions entry.
  const extensionsBlock = sidebarSource.match(
    /<div className="sidebar-extensions">[\s\S]*?<\/div>/,
  )?.[0] ?? "";
  assert.match(extensionsBlock, /workbenchNavigation\(activeWorkbench\)\.map/);
  assert.match(extensionsBlock, /data-nav=\{target\}/);
  assert.match(extensionsBlock, /aria-pressed=\{page === target\}/);
  assert.match(
    sidebarSource,
    /plugins: \{ label: t\("nav\.plugins"\), icon: <IconPlug size=\{14\} aria-hidden \/> \}/,
  );
  // The footer no longer hosts the plugins destination.
  const footerBlock = sidebarSource.slice(
    sidebarSource.indexOf('<div className="sidebar-footer no-drag">'),
  );
  assert.doesNotMatch(footerBlock, /data-nav="plugins"/);
  assert.doesNotMatch(sidebarSource, /data-nav="theme"/);
  assert.match(
    sidebarSource,
    /<NotificationCenter onBeforeOpen=\{\(\) => closeMenus\(false\)\} \/>/,
  );
  // Logs live in Settings → About; the footer stays down to daily controls.
  assert.doesNotMatch(sidebarSource, /openLogs/);
  // Every action is icon-only, so each needs a label for pointer and AT users.
  const actions = sidebarSource
    .split("<TooltipButton")
    .filter((chunk) => /className=(?:"footer-action"|\{`footer-action )/.test(chunk));
  assert.equal(actions.length, 2);
  for (const action of actions) {
    const attrs = action.slice(0, action.indexOf(">"));
    assert.match(attrs, /tooltip=/);
    assert.match(attrs, /ariaLabel=/);
  }
  // Footer destinations report their active state to assistive tech.
  const footerAttributes = (marker) => {
    const at = footerBlock.indexOf(marker);
    if (at < 0) return "";
    return footerBlock.slice(
      footerBlock.lastIndexOf("<TooltipButton", at),
      footerBlock.indexOf("</TooltipButton>", at),
    );
  };
  assert.match(
    footerAttributes('data-nav="settings"'),
    /aria-pressed=\{page === "settings"\}/,
  );
  assert.match(footerAttributes('data-nav="scheduled"'), /aria-pressed=\{page === "scheduled"\}/);
});

test("footer sits on the sidebar content grid without a hairline", () => {
  const block = globalStyles.match(/\.sidebar-footer\s*\{[^}]+\}/)?.[0] ?? "";
  // Zero side padding keeps the chip text and trailing icon aligned with the
  // nav rows that .sidebar-body already insets by 8px. D297: the footer is set
  // apart from the nav by `margin-top: auto` and its own padding, not a rule.
  assert.match(block, /padding:\s*7px 0 2px/);
  assert.doesNotMatch(block, /border-top/);
  assert.match(globalStyles, /\.footer-build\s*\{[^}]*padding:\s*5px 8px/s);
});

test("footer action buttons share the notification trigger's hit target", () => {
  const block = globalStyles.match(/\.footer-action\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(block, /width:\s*32px/);
  assert.match(block, /height:\s*32px/);
  assert.match(block, /transition:[^;]*var\(--motion-duration-fast\)/);
});

test("build chip surfaces the version and only dots an actionable update", () => {
  assert.match(sidebarSource, /const update = useUpdateState\(\)/);
  assert.match(
    sidebarSource,
    /update\?\.status === "available" \|\| update\?\.status === "downloaded"/,
  );
  assert.match(sidebarSource, /className="footer-build-dot"/);
  // An actionable update routes to the Settings row that can act on it.
  assert.match(sidebarSource, /setSettingsAnchor\("updates\.title"\)/);
  assert.match(sidebarSource, /setSettingsTab\("about"\)/);
  assert.match(sidebarSource, /api\.updatesCheck\(\)/);
  const dot = globalStyles.match(/\.footer-build-dot\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(dot, /background:\s*var\(--ds-accent\)/);
});
