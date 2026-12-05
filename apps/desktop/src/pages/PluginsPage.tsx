import { useEffect, useRef, useState } from "react";
import { Button, TooltipButton, cx } from "../components/ui";
import {
  IconBookOpen,
  IconCloudDown,
  IconDownload,
  IconMore,
  IconPlug,
  IconServer,
  IconSparkles,
} from "../components/icons";
import { AnchoredMenu } from "../components/settings/AnchoredMenu";
import { SearchField } from "../features/plugins/presentation";
import { InstalledPluginsPanel } from "../features/plugins/InstalledPluginsPanel";
import { MarketplacePanel } from "../features/plugins/MarketplacePanel";
import { PluginDetailSheet } from "../features/plugins/PluginDetailSheet";
import { PluginDialogs } from "../features/plugins/PluginDialogs";
import { usePluginsPage } from "../features/plugins/usePluginsPage";
import { useExtensionCapabilityIds } from "../features/plugins/useExtensionCapabilityIds";
import { SkillMarketPanel } from "../components/settings/SkillMarketPanel";
import { McpMarketPanel } from "../components/settings/McpMarketPanel";

type ExtTab = "plugins" | "skills" | "connectors";

const EXT_TABS: Array<{
  id: ExtTab;
  icon: typeof IconPlug;
  titleKey: string;
  heroKindKey: string;
  heroSubKey: string;
}> = [
  {
    id: "plugins",
    icon: IconPlug,
    titleKey: "plugins.extTabPlugins",
    heroKindKey: "plugins.extHeroKindPlugins",
    heroSubKey: "plugins.extHeroSubPlugins",
  },
  {
    id: "skills",
    icon: IconBookOpen,
    titleKey: "plugins.extTabSkills",
    heroKindKey: "plugins.extHeroKindSkills",
    heroSubKey: "plugins.extHeroSubSkills",
  },
  {
    id: "connectors",
    icon: IconServer,
    titleKey: "plugins.extTabConnectors",
    heroKindKey: "plugins.extHeroKindConnectors",
    heroSubKey: "plugins.extHeroSubConnectors",
  },
];

export function PluginsPage() {
  const page = usePluginsPage();
  const {
    t,
    tab,
    setTab,
    refreshMarket,
    query,
    setQuery,
    headerMenu,
    setHeaderMenu,
    overflowActions,
    stats,
    installedQuery,
    setInstalledQuery,
    marketLoading,
    market,
    showToast,
  } = page;

  const [extTab, setExtTab] = useState<ExtTab>("plugins");
  const { skillIds, connectorIds, reloadCapabilityIds } = useExtensionCapabilityIds();

  /**
   * Pending updates are announced once, where the user is looking, instead of
   * holding a banner open across the route. Applying them keeps its entry on
   * the header menu (`plugins.applyAutoUpdates`), and a count that was already
   * on screen when the page opened is not news.
   */
  const reportedUpdatesRef = useRef<number | null>(null);
  useEffect(() => {
    const reported = reportedUpdatesRef.current;
    reportedUpdatesRef.current = stats.updates;
    if (reported === null || reported === stats.updates || stats.updates === 0) return;
    showToast(t("plugins.updatesReady", { count: stats.updates }), { variant: "info" });
  }, [stats.updates, showToast, t]);

  const activeTab = EXT_TABS.find((entry) => entry.id === extTab) ?? EXT_TABS[0];
  const installedCount =
    extTab === "plugins" ? stats.total : extTab === "skills" ? skillIds.length : connectorIds.length;

  return (
    <div className="route-scroll">
      <div className="page-frame extensions-page" data-ext-tab={extTab}>
        <div className="extensions-topbar">
          <nav className="extensions-tabs" role="tablist" aria-label={t("plugins.title")}>
            {EXT_TABS.map((entry) => {
              const Icon = entry.icon;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  aria-selected={extTab === entry.id}
                  className={cx("extensions-tab", extTab === entry.id && "active")}
                  onClick={() => setExtTab(entry.id)}
                >
                  <Icon size={14} aria-hidden />
                  <span>{t(entry.titleKey)}</span>
                </button>
              );
            })}
          </nav>

          {extTab !== "plugins" ? (
            <div className="extensions-topbar-actions">
              <span className="extensions-installed-badge" aria-live="polite">
                {t("plugins.installedBadge", { count: installedCount })}
              </span>
            </div>
          ) : null}
        </div>

        <section className="extensions-hero" data-theme={extTab}>
          <div className="extensions-hero-copy">
            <h1 className="extensions-hero-title">
              {t("plugins.extHeroDiscover")}{" "}
              <span className="extensions-hero-accent">{t(activeTab.heroKindKey)}</span>
            </h1>
            <p className="extensions-hero-subtitle">{t(activeTab.heroSubKey)}</p>
          </div>
          <div className="extensions-hero-art" aria-hidden>
            <span className="extensions-hero-bubble is-1">
              <IconSparkles size={18} />
            </span>
            <span className="extensions-hero-bubble is-2">
              <activeTab.icon size={22} />
            </span>
            <span className="extensions-hero-bubble is-3">
              <IconBookOpen size={16} />
            </span>
          </div>
        </section>

        {extTab === "plugins" ? (
          <>
            <div className="plugins-toolbar">
              <div className="plugins-segment" role="tablist" aria-label={t("plugins.title")}>
                <button
                  type="button"
                  role="tab"
                  id="plugins-tab-installed"
                  aria-selected={tab === "installed"}
                  aria-controls="plugins-panel-installed"
                  className={cx("plugins-segment-btn", tab === "installed" && "active")}
                  onClick={() => setTab("installed")}
                >
                  {t("plugins.tabInstalled")}
                  <span className="plugins-segment-count">{stats.total}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id="plugins-tab-market"
                  aria-selected={tab === "market"}
                  aria-controls="plugins-panel-market"
                  className={cx("plugins-segment-btn", tab === "market" && "active")}
                  onClick={() => setTab("market")}
                >
                  {t("plugins.tabMarket")}
                  {market.length ? (
                    <span className="plugins-segment-count">{market.length}</span>
                  ) : null}
                </button>
              </div>
              <div className="plugins-toolbar-end">
                {tab === "market" ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void refreshMarket(query, { refreshRemote: true })}
                  >
                    <IconCloudDown size={14} />
                    {t("plugins.refreshMarket")}
                  </Button>
                ) : (
                  <Button variant="primary" size="sm" onClick={() => setTab("market")}>
                    <IconDownload size={14} />
                    {t("plugins.browseMarket")}
                  </Button>
                )}
                <SearchField
                  value={tab === "market" ? query : installedQuery}
                  onChange={tab === "market" ? setQuery : setInstalledQuery}
                  placeholder={
                    tab === "market"
                      ? t("plugins.marketSearchPlaceholder")
                      : t("plugins.searchInstalled")
                  }
                />
                <span className="extensions-installed-badge" aria-live="polite">
                  {t("plugins.installedBadge", { count: stats.total })}
                </span>
                <AnchoredMenu
                  className="plugins-menu-wrap"
                  open={headerMenu}
                  onClose={() => setHeaderMenu(false)}
                  menuClassName="plugins-menu is-end"
                  label={t("plugins.moreActions")}
                  role="menu"
                  align="end"
                  trigger={(ref) => (
                    <TooltipButton
                      ref={ref}
                      type="button"
                      className="plugins-icon-btn plugins-header-menu"
                      ariaLabel={t("plugins.moreActions")}
                      tooltip={t("plugins.moreActions")}
                      aria-haspopup="menu"
                      aria-expanded={headerMenu}
                      onClick={() => setHeaderMenu((open) => !open)}
                    >
                      <IconMore size={16} />
                    </TooltipButton>
                  )}
                >
                  {overflowActions.map((action) => (
                    <button
                      key={action.key}
                      type="button"
                      role="menuitem"
                      data-action={action.key}
                      onClick={() => {
                        setHeaderMenu(false);
                        void action.run();
                      }}
                    >
                      {t(`plugins.${action.key}`)}
                    </button>
                  ))}
                </AnchoredMenu>
                {tab === "installed" ? (
                  page.plugins.length ? (
                    page.installedQuery.trim() ? (
                      <span className="plugins-result-count" aria-live="polite">
                        {t("plugins.resultCount", {
                          count: page.filteredInstalled.length,
                          total: page.plugins.length,
                        })}
                      </span>
                    ) : null
                  ) : null
                ) : marketLoading ? (
                  <span className="plugins-result-count" aria-live="polite">
                    {t("plugins.marketLoading")}
                  </span>
                ) : null}
              </div>
            </div>
            {tab === "installed" ? (
              <InstalledPluginsPanel {...page} />
            ) : (
              <MarketplacePanel {...page} />
            )}
          </>
        ) : null}

        {extTab === "skills" ? (
          <div className="extensions-capability-panel">
            <SkillMarketPanel
              installedIds={skillIds}
              onBack={() => void reloadCapabilityIds()}
              onInstalled={() => void reloadCapabilityIds()}
            />
          </div>
        ) : null}

        {extTab === "connectors" ? (
          <div className="extensions-capability-panel">
            <McpMarketPanel
              level="global"
              installedIds={connectorIds}
              onBack={() => void reloadCapabilityIds()}
              onInstalled={() => void reloadCapabilityIds()}
            />
          </div>
        ) : null}
      </div>

      <PluginDetailSheet {...page} />
      <PluginDialogs {...page} />
    </div>
  );
}
