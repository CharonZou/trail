import {
  type CSSProperties,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useState,
} from "react";
import { ConversationTopbar } from "../../components/ConversationTopbar";
import { ExtensionPromptHost } from "../../components/ExtensionPromptDialog";
import {
  IconChevronLeft,
  IconNewSession,
  IconPanel,
  IconPanelOpen,
} from "../../components/icons";
import { LifecycleConfirmationDialog } from "../../components/LifecycleConfirmationDialog";
import { ProjectCreateDialog } from "../../components/ProjectCreateDialog";
import { SearchDialog } from "../../components/SearchDialog";
import { Sidebar } from "../../components/Sidebar";
import { SidebarRail } from "../../components/SidebarRail";
import { StartupRecovery } from "../../components/StartupRecovery";
import { ToastHost } from "../../components/Toast";
import { UpdateBanner } from "../../components/UpdateBanner";
import { cx, TooltipButton } from "../../components/ui";
import { WindowControls } from "../../components/WindowControls";
import { useCopyTex } from "../../hooks/use-copy-tex";
import { api } from "../../lib/api";
import { PortalVisibilityProvider } from "../../lib/portal-visibility";
import { useAppStore } from "../../stores/app-store";
import { workPanelLayout } from "../../lib/work-panel-resize";
import { PluginRendererHost } from "../../plugins/renderer-host/PluginRendererHost";
import { LiveVoiceStatusHost } from "../voice/live/LiveVoiceStatusHost";
import { WorkbenchPlaceholder } from "../workbench/WorkbenchPlaceholder";
import { WorkbenchSurface } from "../workbench/WorkbenchSurface";
import {
  DEFAULT_WORKBENCH,
  findWorkbench,
  isOrchestrationWorkbench,
  mergeWorkbenches,
  resolveWorkbenchRef,
} from "../workbench/workbench-registry";
import { CollapsedTitlebarActions, HistoryTitlebarActions, RoutePending } from "./chrome";
import { useAppShellRuntime } from "./useAppShellRuntime";

const SettingsPage = lazy(() =>
  import("../../pages/SettingsPage").then((module) => ({
    default: module.SettingsPage,
  })),
);
const ScheduledPage = lazy(() =>
  import("../../pages/ScheduledPage").then((module) => ({
    default: module.ScheduledPage,
  })),
);
const PluginsPage = lazy(() =>
  import("../../pages/PluginsPage").then((module) => ({
    default: module.PluginsPage,
  })),
);
const AssetCenterPage = lazy(() =>
  import("../../pages/AssetCenterPage").then((module) => ({
    default: module.AssetCenterPage,
  })),
);
const KnowledgePage = lazy(() =>
  import("../../pages/KnowledgePage").then((module) => ({
    default: module.KnowledgePage,
  })),
);
const AgentAppsPage = lazy(() =>
  import("../../pages/AgentAppsPage").then((module) => ({
    default: module.AgentAppsPage,
  })),
);
const WorkbenchHubPage = lazy(() =>
  import("../workbench/WorkbenchHubPage").then((module) => ({
    default: module.WorkbenchHubPage,
  })),
);
const OrchestrationCommandBoard = lazy(() =>
  import("../orchestration/OrchestrationCommandBoard").then((module) => ({
    default: module.OrchestrationCommandBoard,
  })),
);
const OrchestrationTasksPage = lazy(() =>
  import("../orchestration/OrchestrationTasksPage").then((module) => ({
    default: module.OrchestrationTasksPage,
  })),
);
const OrchestrationWorkflowsPage = lazy(() =>
  import("../orchestration/OrchestrationWorkflowsPage").then((module) => ({
    default: module.OrchestrationWorkflowsPage,
  })),
);
const OrchestrationBotsPage = lazy(() =>
  import("../orchestration/OrchestrationBotsPage").then((module) => ({
    default: module.OrchestrationBotsPage,
  })),
);
const OrchestrationAutomationPage = lazy(() =>
  import("../orchestration/OrchestrationAutomationPage").then((module) => ({
    default: module.OrchestrationAutomationPage,
  })),
);
import { OrchestrationCompanionFab } from "../orchestration/OrchestrationCompanionFab";
const loadChatSurface = () => import("../../components/ChatSurface");
const ChatSurface = lazy(() =>
  loadChatSurface().then((module) => ({
    default: module.ChatSurface,
  })),
);
const loadWorkPanel = () => import("../../components/workpanel/WorkPanel");
const WorkPanel = lazy(() =>
  loadWorkPanel().then((module) => ({ default: module.WorkPanel })),
);

export function AppShell() {
  const {
    t,
    ready,
    page,
    workbench,
    pluginWorkbenches,
    activeSessionId,
    workPanelOpen,
    searchOpen,
    setSearchOpen,
    sidebarCollapsed,
    sidebarEntering,
    sidebarExiting,
    sidebarWidth,
    sidebarWidthMax,
    handleSidebarWidthChange,
    handleSidebarWidthCommit,
    handleSidebarResizeCollapse,
    toggleSidebar,
    reopenSidebar,
    autoCollapseSidebar,
    appShellRef,
    shellWidth,
    runMenuCommand,
    handleSidebarAnimationEnd,
    presentedWorkPanelOpen,
    workPanelExiting,
    workPanelExitGeneration,
    finishWorkPanelExit,
    togglePresentedWorkPanel,
    workPanelMaximized,
    toggleWorkPanelMaximize,
    backendDown,
    archMismatch,
    setArchMismatch,
    showSplash,
    splash,
    startupPhase,
    startupWaitedMs,
    retryStartup,
    startupRetrying,
    settingsCompact,
    appFrame,
    sidebarToggleShortcut,
    workPanelToggleTooltip,
    requestedWorkPanelWidth,
  } = useAppShellRuntime();
  const [toastAnchor, setToastAnchor] = useState<HTMLElement | null>(null);
  const workbenchEntries = mergeWorkbenches(pluginWorkbenches);
  // Resolve against the current known entries here too: a stale ref from a
  // plugin that just unloaded must fall back to the default surface even
  // before the next store refresh lands.
  const resolvedWorkbench = resolveWorkbenchRef(workbench, workbenchEntries);
  const activeWorkbench = findWorkbench(resolvedWorkbench, workbenchEntries);
  const isNormalWorkbench = resolvedWorkbench === DEFAULT_WORKBENCH;
  const isOrchestrationMode = isOrchestrationWorkbench(activeWorkbench);
  const setPage = useAppStore((s) => s.setPage);
  // A shell workbench owns every pixel of the window, including the host
  // chrome, so the page the host serves carries the only way back. Main relays
  // that click here; the renderer owns the surface choice, so it closes the
  // plugin view and restores the default workbench.
  useEffect(() => {
    return api.onShellExit(() => {
      const state = useAppStore.getState();
      const entry = findWorkbench(
        state.workbench,
        mergeWorkbenches(state.pluginWorkbenches),
      );
      if (entry?.pluginId && entry.workbenchId) {
        void api
          .pluginViewClose(entry.pluginId, entry.workbenchId)
          .catch(() => undefined);
      }
      state.setWorkbench(DEFAULT_WORKBENCH);
      state.setPage("chat");
    });
  }, []);
  // A plugin-contributed workbench takes over the whole shell while the user
  // stays on its own home surface: it owns the left navigation and the main
  // area, so the host sidebar, icon rail and chat topbar step aside.
  const isPluginWorkbench = !isNormalWorkbench && !!activeWorkbench?.pluginId;
  /**
   * A shell workbench ships a whole product surface, so it covers every page
   * except the hub — the one place a user chooses a mode or removes the
   * plugin. The takeover topbar stays as the only way back to the hub.
   */
  const shellWorkbench = activeWorkbench?.shell === true;
  /** True while a whole-product workbench, not the host, owns every page. */
  const shellTakeOver = isPluginWorkbench && !isOrchestrationMode && shellWorkbench && page !== "workbenches";
  const takeOver =
    isPluginWorkbench && !isOrchestrationMode && (page === "chat" || (shellWorkbench && page !== "workbenches"));
  useCopyTex();

  useEffect(() => {
    void loadChatSurface().catch((error: unknown) => {
      console.error("Failed to preload the chat surface", error);
    });
  }, []);

  useEffect(() => {
    if (!ready || page !== "chat" || !workPanelOpen) return;
    void loadWorkPanel().catch((error: unknown) => {
      console.error("Failed to preload the work panel", error);
    });
  }, [page, ready, workPanelOpen]);

  const pendingWorkPanelWidth = workPanelLayout({
    containerWidth: shellWidth,
    sidebarWidth,
    sidebarCollapsed,
    requestedPanelWidth: requestedWorkPanelWidth,
    maximized: workPanelMaximized,
  }).panelWidth;

  // A boot that never reaches the shell gets a surface it can act on instead of
  // a window that only knows how to wait (issue #831). Rendered as a direct child
  // of the shell so it can layer above the splash and below the window controls.
  const startupRecovery =
    startupPhase === "starting" ? null : (
      <StartupRecovery
        phase={startupPhase}
        waitedMs={startupWaitedMs}
        onRetry={retryStartup}
        retrying={startupRetrying}
        down={backendDown}
      />
    );

  let shell: ReactNode = null;
  if (ready) {
    shell = (
      <>
        <PortalVisibilityProvider visible={page !== "settings"}>
          <div
            className="app-chat-shell"
            /* The compact tier's scrim dims this tree, so it has to keep
               painting; the full-window takeover owns the whole surface and
               hides it. Either way it stays inert below. */
            hidden={page === "settings" && !settingsCompact && !shellTakeOver}
            inert={page === "settings" && !shellTakeOver ? true : undefined}
          >
            {!takeOver && (!sidebarCollapsed || sidebarExiting) ? (
              <Sidebar
                className={cx(isOrchestrationMode && "is-orchestration-mode", sidebarEntering && "is-entering", sidebarExiting && "is-exiting")}
                onAnimationEnd={handleSidebarAnimationEnd}
                onToggleSidebar={toggleSidebar}
                sidebarToggleShortcut={sidebarToggleShortcut}
                sidebarWidth={sidebarWidth}
                widthMax={sidebarWidthMax}
                onWidthChange={handleSidebarWidthChange}
                onWidthCommit={handleSidebarWidthCommit}
                onResizeCollapse={handleSidebarResizeCollapse}
              />
            ) : !takeOver ? (
              /* Collapsed: the icon rail keeps the left edge occupied instead
                 of unmounting the whole column, so destinations stay reachable
                 and the collapsed shell still shows the current one. */
              <SidebarRail className={cx(isOrchestrationMode && "is-orchestration-mode", sidebarEntering && "is-entering")} />
            ) : null}

            {workPanelMaximized && (
              /* MainChat is absent; the panel header owns dragging while this
                 pass-through row keeps the shell controls available. */
              <div
                className={cx(
                  "window-chrome-row",
                  sidebarCollapsed ? "sidebar-collapsed" : "sidebar-expanded",
                )}
              >
                {sidebarCollapsed && (
                  <CollapsedTitlebarActions
                    onToggleSidebar={toggleSidebar}
                    onNewTask={() => void runMenuCommand("newTask")}
                    sidebarToggleShortcut={sidebarToggleShortcut}
                  />
                )}
                {!sidebarCollapsed && (
                  <TooltipButton
                    type="button"
                    className="title-nav-btn"
                    tooltip={t("nav.newTask")}
                    ariaLabel={t("nav.newTask")}
                    data-nav="new-task"
                    onClick={() => void runMenuCommand("newTask")}
                  >
                    <IconNewSession size={15} />
                  </TooltipButton>
                )}
                <div className="window-chrome-drag" aria-hidden />
              </div>
            )}

            {!workPanelMaximized && (
              <section
                ref={setToastAnchor}
                className={cx(
                  "main-pane",
                  takeOver && "main-pane-takeover",
                  shellTakeOver && "main-pane-shell",
                )}
              >
                {takeOver ? (
                  <div
                    className={cx(
                      "takeover-topbar no-drag",
                      shellTakeOver && "takeover-topbar-floating",
                    )}
                  >
                    <button
                      type="button"
                      className="takeover-back"
                      onClick={() => setPage("workbenches")}
                      title={t("workbench.hub.title")}
                      aria-label={t("workbench.hub.title")}
                    >
                      <IconChevronLeft size={15} aria-hidden />
                      <span>{t("workbench.hub.title")}</span>
                    </button>
                    <div className="takeover-topbar-drag" aria-hidden />
                  </div>
                ) : page === "chat" && (isNormalWorkbench || isOrchestrationMode) ? (
                  <ConversationTopbar
                    sidebarCollapsed={sidebarCollapsed}
                    workPanelOpen={presentedWorkPanelOpen}
                    onToggleSidebar={toggleSidebar}
                    onNewTask={() => void runMenuCommand("newTask")}
                    onOpenSearch={() => setSearchOpen(true)}
                  />
                ) : (
                  <div
                    className={cx(
                      "main-titlebar",
                      presentedWorkPanelOpen && "work-panel-open",
                    )}
                  >
                    <div className="main-titlebar-left no-drag">
                      <HistoryTitlebarActions />
                      {sidebarCollapsed && (
                        <CollapsedTitlebarActions
                          onToggleSidebar={reopenSidebar}
                          onNewTask={() => void runMenuCommand("newTask")}
                          sidebarToggleShortcut={sidebarToggleShortcut}
                        />
                      )}
                    </div>
                  </div>
                )}
                {page !== "settings" ? <UpdateBanner /> : null}

                {backendDown && (
                  <div
                    className={`backend-banner no-drag ${backendDown.fatal ? "fatal" : "warn"}`}
                    role="status"
                  >
                    <span className="backend-dot" aria-hidden />
                    <span>
                      {backendDown.fatal
                        ? backendDown.message === "GLIBC_UNSUPPORTED"
                          ? t("status.unsupportedGlibc")
                          : backendDown.message === "DB_SCHEMA_TOO_NEW"
                            ? t("status.dbSchemaTooNew", {
                                found: backendDown.schema?.found ?? "?",
                                supported: backendDown.schema?.supported ?? "?",
                              })
                            : t("status.fatal")
                        : t("status.restarting")}
                    </span>
                    {backendDown.fatal && (
                      <button
                        type="button"
                        className="backend-action"
                        onClick={() => void api.openLogs()}
                      >
                        {t("status.openLogs")}
                      </button>
                    )}
                  </div>
                )}

                {archMismatch && (
                  <div className="backend-banner no-drag warn" role="status">
                    <span className="backend-dot" aria-hidden />
                    <span>
                      {t("status.archMismatch", {
                        buildArch: t(
                          `status.archNames.${archMismatch.platform}.${archMismatch.processArch}`,
                          { defaultValue: archMismatch.processArch },
                        ),
                        machineArch: t(
                          `status.archNames.${archMismatch.platform}.${archMismatch.machineArch}`,
                          { defaultValue: archMismatch.machineArch },
                        ),
                      })}
                    </span>
                    <button
                      type="button"
                      className="backend-action"
                      onClick={() => setArchMismatch(null)}
                    >
                      {t("status.dismissArchMismatch")}
                    </button>
                  </div>
                )}

                <Suspense fallback={<RoutePending />}>
                  {shellTakeOver && activeWorkbench?.pluginId && activeWorkbench.workbenchId ? (
                    <WorkbenchSurface
                      pluginId={activeWorkbench.pluginId}
                      workbenchId={activeWorkbench.workbenchId}
                      title={activeWorkbench.title ?? activeWorkbench.ref}
                      shell
                    />
                  ) : page === "workbenches" ? (
                    <div className="route-surface route-page">
                      <WorkbenchHubPage />
                    </div>
                  ) : page === "orchestration" && isOrchestrationMode ? (
                    <div className="route-surface route-page">
                      <OrchestrationCommandBoard />
                    </div>
                  ) : page === "tasks" && isOrchestrationMode ? (
                    <div className="route-surface route-page">
                      <OrchestrationTasksPage />
                    </div>
                  ) : page === "workflows" && isOrchestrationMode ? (
                    <div className="route-surface route-page">
                      <OrchestrationWorkflowsPage />
                    </div>
                  ) : page === "bots" && isOrchestrationMode ? (
                    <div className="route-surface route-page">
                      <OrchestrationBotsPage />
                    </div>
                  ) : page === "automation" && isOrchestrationMode ? (
                    <div className="route-surface route-page">
                      <OrchestrationAutomationPage />
                    </div>
                  ) : page === "scheduled" ? (
                    <div className="route-surface route-page">
                      <ScheduledPage />
                    </div>
                  ) : page === "plugins" ? (
                    <div className="route-surface route-page">
                      <PluginsPage />
                    </div>
                  ) : page === "assets" ? (
                    <div className="route-surface route-page">
                      <AssetCenterPage />
                    </div>
                  ) : page === "knowledge" ? (
                    <div className="route-surface route-page">
                      <KnowledgePage />
                    </div>
                  ) : page === "apps" ? (
                    <div className="route-surface route-page">
                      <AgentAppsPage />
                    </div>
                  ) : !isNormalWorkbench &&
                  !isOrchestrationMode &&
                  activeWorkbench?.pluginId &&
                  activeWorkbench.workbenchId ? (
                    <WorkbenchSurface
                      pluginId={activeWorkbench.pluginId}
                      workbenchId={activeWorkbench.workbenchId}
                      title={activeWorkbench.title ?? activeWorkbench.ref}
                    />
                  ) : !isNormalWorkbench && !isOrchestrationMode ? (
                    <WorkbenchPlaceholder entry={activeWorkbench} />
                  ) : (
                    <ChatSurface visible={page === "chat"} />
                  )}
                </Suspense>
              </section>
            )}

            {!takeOver && (presentedWorkPanelOpen || workPanelExiting) && (
              <Suspense
                fallback={
                  <aside
                    className="work-panel work-panel-pending"
                    role="status"
                    aria-label={t("app.loadingView")}
                    style={
                      {
                        "--work-panel-width": `${pendingWorkPanelWidth}px`,
                      } as CSSProperties
                    }
                  >
                    <span className="route-pending-indicator" aria-hidden />
                  </aside>
                }
              >
                <WorkPanel
                  panelBlocked={searchOpen}
                  exiting={workPanelExiting}
                  onExitAnimationEnd={() =>
                    finishWorkPanelExit(workPanelExitGeneration.current)
                  }
                  containerWidth={shellWidth}
                  sidebarWidth={sidebarWidth}
                  sidebarCollapsed={sidebarCollapsed}
                  sidebarExiting={sidebarExiting}
                  onAutoCollapseSidebar={autoCollapseSidebar}
                  maximized={workPanelMaximized}
                  onToggleMaximize={toggleWorkPanelMaximize}
                />
              </Suspense>
            )}

            {!takeOver && (
              <TooltipButton
                type="button"
                className="app-work-panel-toggle no-drag"
                tooltip={workPanelToggleTooltip}
                ariaLabel={workPanelToggleTooltip}
                aria-pressed={workPanelOpen || presentedWorkPanelOpen}
                disabled={!activeSessionId && !presentedWorkPanelOpen && !workPanelExiting}
                onClick={togglePresentedWorkPanel}
              >
                <span className="app-work-panel-toggle-icon" aria-hidden>
                  <IconPanel size={15} />
                  <IconPanelOpen size={15} />
                </span>
              </TooltipButton>
            )}

            {!takeOver && !shellTakeOver ? <OrchestrationCompanionFab /> : null}
          </div>
        </PortalVisibilityProvider>
        {page === "settings" && !shellTakeOver ? (
          <Suspense fallback={<RoutePending />}>
            <SettingsPage />
          </Suspense>
        ) : null}
        <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
        <ToastHost anchorElement={page === "settings" ? null : toastAnchor} />
        <LiveVoiceStatusHost />
        <PluginRendererHost />
        <ExtensionPromptHost />
        {page === "settings" ? <UpdateBanner /> : null}
      </>
    );
  }

  return (
    <div
      ref={appShellRef}
      className={cx(
        "app-shell",
        !ready && "app-shell-boot",
        page === "settings" && ready && "settings-mode",
        /* The floating frame plates the working surface; Settings owns its own
           tier, so the frame class steps aside while Settings is open. */
        appFrame === "floating" && page !== "settings" && "app-frame-floating",
        sidebarCollapsed && "sidebar-collapsed",
        workPanelMaximized && "work-panel-maximized",
        takeOver && "workbench-takeover",
        showSplash && "is-booting",
      )}
      style={{ "--ds-sidebar-width": `${sidebarWidth}px` } as CSSProperties}
    >
      <div className="app-scenic-backdrop" aria-hidden />
      {shell}
      {/* Outside pane stacking; skip splash so the band cannot cover boot chrome. */}
      {/* `showSplash` stays true for as long as the shell is not ready, so a
          bare `!showSplash` test would leave the recovery surface without any
          window controls — the only ones a frameless Windows/Linux window has.
          The controls therefore follow the boot surface that is actually up. */}
      {(ready && !showSplash) || startupPhase !== "starting" ? (
        <WindowControls />
      ) : null}
      <ProjectCreateDialog />
      <LifecycleConfirmationDialog />
      {splash}
      {startupRecovery}
    </div>
  );
}
