import { useState } from "react";
import type { MarketPluginSummary } from "@trail/shared";
import { Button, cx, portalOverlay } from "../../components/ui";
import { IconCheck, IconSearch, IconShield, IconX } from "../../components/icons";
import { PermissionChips, RatingChip } from "./presentation";
import { ReviewTicker } from "./ReviewTicker";
import {
  formatDate,
  showsVerifiedBadge,
} from "./model";
import { isBuiltinModeId } from "./builtin-modes";
import { PluginMark } from "./PluginMark";
import type { PluginsPageModel } from "./usePluginsPage";

export function MarketplacePanel({
  t,
  locale,
  query,
  setQuery,
  refreshMarket,
  categories,
  category,
  setCategory,
  marketLoading,
  market,
  visibleMarket,
  installedById,
  enabledById,
  enterBuiltinMode,
  selectedId,
  openDetail,
  isPluginBusy,
  queueInstall,
  reviewSummaries,
  reviewTickers,
}: PluginsPageModel) {
  const [intro, setIntro] = useState<MarketPluginSummary | null>(null);

  const openIntro = (item: MarketPluginSummary) => setIntro(item);
  const closeIntro = () => setIntro(null);
  const enterIntro = (id: string) => {
    closeIntro();
    enterBuiltinMode(id);
  };

  return (
          <div
            id="plugins-panel-market"
            role="tabpanel"
            aria-labelledby="plugins-tab-market"
            className="plugins-panel"
          >
            {categories.length > 1 ? (
              <div
                className="plugins-filters"
                role="group"
                aria-label={t("plugins.categories")}
              >
                <button
                  type="button"
                  className={cx("plugins-filter", !category && "active")}
                  aria-pressed={!category}
                  onClick={() => setCategory("")}
                >
                  {t("plugins.categoryAll")}
                </button>
                {categories.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={cx("plugins-filter", category === value && "active")}
                    aria-pressed={category === value}
                    onClick={() => setCategory(category === value ? "" : value)}
                  >
                    {t(`plugins.category.${value}`, { defaultValue: value })}
                  </button>
                ))}
              </div>
            ) : null}

            {marketLoading && market.length === 0 ? (
              <div className="plugins-card-grid" aria-hidden>
                {[0, 1, 2, 3].map((index) => (
                  <div key={index} className="plugins-card is-skeleton">
                    <span className="plugins-skeleton-line is-short" />
                    <span className="plugins-skeleton-line" />
                    <span className="plugins-skeleton-line is-long" />
                  </div>
                ))}
              </div>
            ) : visibleMarket.length === 0 ? (
              <div className="plugins-empty">
                <span className="plugins-empty-icon" aria-hidden>
                  <IconSearch size={18} />
                </span>
                <p className="plugins-empty-title">{t("plugins.marketEmpty")}</p>
                <div className="plugins-empty-actions">
                  {query || category ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setQuery("");
                        setCategory("");
                      }}
                    >
                      {t("plugins.clearSearch")}
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    onClick={() => void refreshMarket(query, { refreshRemote: true })}
                  >
                    {t("plugins.refreshMarket")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="plugins-card-grid" role="list">
                {visibleMarket.map((item) => {
                  const installed = installedById.get(item.id);
                  const builtin = isBuiltinModeId(item.id);
                  const builtinEnabled = builtin && enabledById.get(item.id) === true;
                  const upgradable = !!installed && !!item.updateAvailable;
                  // Older hosts do not report the field; absence means the
                  // catalog was trusted, so only an explicit false blocks.
                  const packagePending = item.installable === false;
                  return (
                    <article
                      key={item.id}
                      role="listitem"
                      className={cx("plugins-card", selectedId === item.id && "active")}
                    >
                      <button
                        type="button"
                        className="plugins-card-hit"
                        aria-label={
                          builtin
                            ? t("plugins.enterMode", { name: item.name })
                            : t("plugins.viewDetailsOf", { name: item.name })
                        }
                        onClick={() =>
                          builtin ? openIntro(item) : void openDetail(item.id)
                        }
                      >
                        <span className="plugins-card-head">
                          <PluginMark
                            className="plugins-card-glyph"
                            id={item.id}
                            name={item.name}
                            categories={item.categories}
                          />
                          <span className="plugins-card-ident">
                            <span className="plugins-card-title">
                              <span className="plugins-card-name">{item.name}</span>
                              {builtin ? (
                                <span className="plugins-card-badge">
                                  {t("plugins.builtinMode")}
                                </span>
                              ) : null}
                              {!builtin && showsVerifiedBadge(item) ? (
                                <span
                                  className="plugins-verified"
                                  title={t("plugins.verified")}
                                  aria-label={t("plugins.verified")}
                                >
                                  <IconShield size={12} />
                                </span>
                              ) : null}
                            </span>
                            <span className="plugins-card-meta">
                              <span className="plugins-card-author">{item.author}</span>
                              <span className="plugins-dot" aria-hidden>
                                ·
                              </span>
                              <span>v{item.latestVersion}</span>
                              {item.downloads != null ? (
                                <>
                                  <span className="plugins-dot" aria-hidden>
                                    ·
                                  </span>
                                  <span>
                                    {t("plugins.downloads", { count: item.downloads })}
                                  </span>
                                </>
                              ) : null}
                              <span className="plugins-dot" aria-hidden>
                                ·
                              </span>
                              <span>
                                {installed
                                  ? t("plugins.installedVersion", { version: installed.version })
                                  : t("plugins.updatedOn", {
                                      date: formatDate(item.updatedAt, locale),
                                    })}
                              </span>                            </span>
                          </span>
                        </span>
                        <span className="plugins-card-desc">{item.description}</span>
                        <PermissionChips permissions={item.permissionSummary} />
                      </button>
                      <div className="plugins-card-foot">
                        <RatingChip
                          summary={reviewSummaries[item.id]}
                          locale={locale}
                          showDot={false}
                        />
                        <ReviewTicker ticker={reviewTickers[item.id]} />
                        {builtin && builtinEnabled ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={isPluginBusy(item.id)}
                            onClick={() => openIntro(item)}
                          >
                            {t("plugins.enterModeLabel")}
                          </Button>
                        ) : builtin ? (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={isPluginBusy(item.id)}
                            onClick={() => openIntro(item)}
                          >
                            {isPluginBusy(item.id)
                              ? t("plugins.enablingMode")
                              : t("plugins.enableMode")}
                          </Button>
                        ) : installed && !upgradable ? (
                          <span className="plugins-installed-mark">
                            <IconCheck size={13} />
                            {t("plugins.installedLabel")}
                          </span>
                        ) : (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={isPluginBusy(item.id) || packagePending}
                            title={
                              packagePending
                                ? t("plugins.packagePendingHint", {
                                    version: item.latestVersion,
                                  })
                                : undefined
                            }
                            onClick={() =>
                              queueInstall({
                                id: item.id,
                                name: item.name,
                                permissions: item.permissionSummary ?? [],
                                version: item.latestVersion,
                              })
                            }
                          >
                            {packagePending
                              ? t("plugins.packagePending")
                              : isPluginBusy(item.id)
                                ? t("plugins.installing")
                                : upgradable
                                  ? t("plugins.updateNow")
                                  : t("plugins.install")}
                          </Button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          {intro
            ? portalOverlay(
                <div className="plugins-sheet-layer">
                  <button
                    type="button"
                    className="plugins-sheet-scrim"
                    aria-label={t("plugins.closeDetail")}
                    onClick={closeIntro}
                  />
                  <aside
                    className="plugins-sheet"
                    role="dialog"
                    aria-modal="true"
                    aria-label={intro.name}
                  >
                    <header className="plugins-sheet-head">
                      <PluginMark
                        className="plugins-card-glyph is-large"
                        id={intro.id}
                        name={intro.name}
                        categories={intro.categories}
                      />
                      <div className="plugins-sheet-ident">
                        <h2 className="plugins-sheet-title">
                          {intro.name}
                          <span className="plugins-card-badge">
                            {t("plugins.builtinMode")}
                          </span>
                        </h2>
                        <div className="plugins-sheet-meta">
                          <span className="plugins-row-id">{intro.id}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="plugins-icon-btn"
                        aria-label={t("plugins.closeDetail")}
                        onClick={closeIntro}
                      >
                        <IconX size={15} />
                      </button>
                    </header>

                    <div className="plugins-sheet-body">
                      <p className="plugins-intro-desc">
                        {intro.description ||
                          t("orchestration.board.introDesc", {
                            defaultValue:
                              "一个对话框指挥所有系统：你说需求，AI 拆解任务、派发模块、汇总结果。",
                          })}
                      </p>
                      <ul className="plugins-intro-grid">
                        {[
                          {
                            label: t("orchestration.board.console", { defaultValue: "对话指挥台" }),
                            desc: t("orchestration.board.introConsole", { defaultValue: "一句话拆解、派发、汇报，不用挨个打开工具" }),
                          },
                          {
                            label: t("orchestration.nav.tasks", { defaultValue: "任务中心" }),
                            desc: t("orchestration.board.introTasks", { defaultValue: "待办 / 进行中 / 已完成，进度实时可查" }),
                          },
                          {
                            label: t("orchestration.nav.workflows", { defaultValue: "工作流" }),
                            desc: t("orchestration.board.introFlow", { defaultValue: "重复工作画成流程图，一次搭建后自动运行" }),
                          },
                          {
                            label: t("orchestration.board.agents", { defaultValue: "智能体员工" }),
                            desc: t("orchestration.board.introAgents", { defaultValue: "写手、分析师、助理各司其职，像同事一样接活" }),
                          },
                          {
                            label: t("knowledge.title", { defaultValue: "知识库" }),
                            desc: t("orchestration.board.introKnowledge", { defaultValue: "团队资料统一沉淀，回答有据可查" }),
                          },
                          {
                            label: t("orchestration.nav.automation", { defaultValue: "自动化" }),
                            desc: t("orchestration.board.introAuto", { defaultValue: "定时任务自动触发，不盯屏幕事情也在推进" }),
                          },
                          {
                            label: t("orchestration.board.plugins", { defaultValue: "扩展应用" }),
                            desc: t("orchestration.board.introPlugins", { defaultValue: "接入自定义工作台、Agent 与 AI 应用，能力持续生长" }),
                          },
                        ].map((item) => (
                          <li key={item.label} className="plugins-intro-item">
                            <strong>{item.label}</strong>
                            <span>{item.desc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <footer className="plugins-sheet-cta">
                      <Button variant="secondary" onClick={closeIntro}>
                        {t("orchestration.board.introLater", { defaultValue: "稍后再说" })}
                      </Button>
                      <Button
                        variant="primary"
                        disabled={isPluginBusy(intro.id)}
                        onClick={() => enterIntro(intro.id)}
                      >
                        {isPluginBusy(intro.id)
                          ? t("plugins.enablingMode")
                          : t("plugins.enterModeLabel")}
                      </Button>
                    </footer>
                  </aside>
                </div>,
              )
            : null}
        </div>
);
}
