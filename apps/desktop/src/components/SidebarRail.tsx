import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../stores/app-store";
import { TooltipButton, cx } from "./ui";
import { BrandLogo } from "./BrandLogo";
import { NotificationCenter } from "./NotificationCenter";
import {
  IconBookOpen,
  IconBot,
  IconBrowser,
  IconChat,
  IconClock,
  IconDatabase,
  IconLayoutGrid,
  IconListChecks,
  IconPlug,
  IconSettings,
  IconWorkflow,
  IconZap,
} from "./icons";
import {
  findWorkbench,
  isOrchestrationWorkbench,
  mergeWorkbenches,
  resolveWorkbenchRef,
} from "../features/workbench/workbench-registry";
import { activateWorkbenchNavigation, workbenchNavigation } from "../features/workbench/workbench-navigation";

/**
 * Collapsed shell rail — the icon-only face of the sidebar.
 *
 * The sidebar unmounts when it collapses, which used to leave the shell's left
 * edge empty and push every destination behind the titlebar. This rail keeps a
 * 56px plate in that slot: brand, the four extension destinations, then the
 * footer cluster behind a hairline divider, so the collapsed shell still shows
 * where you are (`aria-pressed` + the active tile) and every destination is one
 * click away.
 *
 * It renders on the shell ground rather than over the sheet, so both window
 * frames read the same: `window` shares one plane with the sidebar, and
 * `floating` plates the rail together with the chrome band around the sheet.
 * The rail therefore takes no `background` of its own beyond the shared
 * `.sidebar-rail` surface rule in `chrome.css`.
 */
export function SidebarRail({ className }: { className?: string }) {
  const { t } = useTranslation();
  const page = useAppStore((state) => state.page);
  const workbench = useAppStore((state) => state.workbench);
  const pluginWorkbenches = useAppStore((state) => state.pluginWorkbenches);
  const setPage = useAppStore((state) => state.setPage);
  const navBack = useAppStore((state) => state.navBack);
  const canNavBack = useAppStore((state) => state.canNavBack);

  const entries = mergeWorkbenches(pluginWorkbenches);
  const activeWorkbench = findWorkbench(resolveWorkbenchRef(workbench, entries), entries);
  const homePage: typeof page = isOrchestrationWorkbench(activeWorkbench) ? "orchestration" : "chat";

  /* Same affordance as the expanded extensions list: pressing the current
   * destination steps back through history, and an empty stack lands on the
   * mode's home, so the rail can never trap the user on a page with no way
   * home. */
  const visit = (target: typeof page) =>
    activateWorkbenchNavigation({
      page,
      target,
      home: homePage,
      canNavBack,
      navBack,
      setPage,
    });

  const item = (
    target: typeof page,
    navId: string,
    label: string,
    icon: ReactNode,
  ) => (
    <TooltipButton
      type="button"
      className={cx("sidebar-rail-btn", page === target && "active")}
      tooltip={label}
      ariaLabel={label}
      aria-pressed={page === target}
      data-nav={navId}
      onClick={() => visit(target)}
    >
      {icon}
    </TooltipButton>
  );

  const presentation: Partial<Record<typeof page, { label: string; icon: ReactNode }>> = {
    workbenches: { label: t("workbench.hub.title"), icon: <IconLayoutGrid size={18} /> },
    orchestration: { label: t("orchestration.nav.dashboard"), icon: <IconChat size={18} /> },
    tasks: { label: t("orchestration.nav.tasks"), icon: <IconListChecks size={18} /> },
    workflows: { label: t("orchestration.nav.workflows"), icon: <IconWorkflow size={18} /> },
    bots: { label: t("orchestration.nav.bots"), icon: <IconBot size={18} /> },
    automation: { label: t("orchestration.nav.automation"), icon: <IconZap size={18} /> },
    knowledge: { label: t("knowledge.title"), icon: <IconBookOpen size={18} /> },
    assets: { label: t("assets.title"), icon: <IconDatabase size={18} /> },
    apps: { label: t("agentApps.title"), icon: <IconBrowser size={18} /> },
    plugins: { label: t("nav.plugins"), icon: <IconPlug size={18} /> },
  };

  return (
    <aside
      className={cx("sidebar-rail", className)}
      aria-label={t("app.shellName")}
    >
      <div className="sidebar-rail-brand" aria-hidden>
        <BrandLogo size={22} />
      </div>
      <div className="sidebar-rail-group">
        {workbenchNavigation(activeWorkbench).map((target) => {
          const entry = presentation[target];
          return entry ? item(target, target, entry.label, entry.icon) : null;
        })}
      </div>
      <div className="sidebar-rail-spacer" aria-hidden />
      <div className="sidebar-rail-divider" aria-hidden />
      <div className="sidebar-rail-group">
        {item("settings", "settings", t("nav.settings"), <IconSettings size={18} />)}
        {item("scheduled", "scheduled", t("scheduled.title"), <IconClock size={18} />)}
        <NotificationCenter iconSize={18} />
      </div>
    </aside>
  );
}
