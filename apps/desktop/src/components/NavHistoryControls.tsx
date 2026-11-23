import {
  KEYBOARD_SHORTCUTS,
  keybindingDisplayParts,
  resolveKeybinding,
  type ShortcutPlatform,
} from "@trail/shared";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../stores/app-store";
import { IconArrowLeft, IconArrowRight } from "./icons";
import { cx, TooltipButton } from "./ui";

/**
 * Pointer affordance for destination history (back/forward).
 *
 * The store owns the stack and the shortcut handling; this component stays a
 * pure view over `navIndex` plus `navStack.length`. Those two values are read
 * as selectors on purpose: `canNavBack` / `canNavForward` are plain functions
 * whose identity never changes, so selecting them would never repaint the
 * buttons when a navigation lands.
 */
export function NavHistoryControls({ className }: { className?: string }) {
  const { t } = useTranslation();
  const navIndex = useAppStore((state) => state.navIndex);
  const navLength = useAppStore((state) => state.navStack.length);
  const navBack = useAppStore((state) => state.navBack);
  const navForward = useAppStore((state) => state.navForward);
  const keybindings = useAppStore((state) => state.settings?.keybindings);
  const platform = (
    typeof window === "undefined"
      ? "darwin"
      : window.piDesktop?.platform ?? "darwin"
  ) as ShortcutPlatform;

  const backLabel = actionTooltip("navigateBack", "nav.back");
  const forwardLabel = actionTooltip("navigateForward", "nav.forward");

  function actionTooltip(
    id: (typeof KEYBOARD_SHORTCUTS)[number]["id"],
    key: string,
  ) {
    const shortcut = KEYBOARD_SHORTCUTS.find((entry) => entry.id === id);
    const label = t(key);
    if (!shortcut) return label;
    const parts = keybindingDisplayParts(
      resolveKeybinding(shortcut, keybindings, platform),
      platform,
    );
    const display = parts.join(platform === "darwin" ? "" : "+");
    return display
      ? t("nav.actionWithShortcut", { action: label, shortcut: display })
      : label;
  }

  const canBack = navIndex > 0;
  const canForward = navIndex < navLength - 1;

  return (
    <div className={cx("history-nav no-drag", className)}>
      <TooltipButton
        type="button"
        className="title-nav-btn"
        tooltip={backLabel}
        ariaLabel={t("nav.back")}
        disabled={!canBack}
        data-nav="nav-back"
        onClick={navBack}
      >
        <IconArrowLeft size={15} />
      </TooltipButton>
      <TooltipButton
        type="button"
        className="title-nav-btn"
        tooltip={forwardLabel}
        ariaLabel={t("nav.forward")}
        disabled={!canForward}
        data-nav="nav-forward"
        onClick={navForward}
      >
        <IconArrowRight size={15} />
      </TooltipButton>
    </div>
  );
}
