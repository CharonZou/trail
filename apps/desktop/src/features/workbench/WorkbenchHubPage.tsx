import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import hubBannerUrl from "../../assets/workbench/hub-banner.png";
import orchestrationModeLogoUrl from "../../assets/workbench/orchestration-mode.png";
import { OverlayBackdrop } from "../../components/OverlayBackdrop";
import { Button, portalOverlay } from "../../components/ui";
import { api } from "../../lib/api";
import { useAppStore } from "../../stores/app-store";
import {
  DEFAULT_WORKBENCH,
  isOrchestrationWorkbench,
  mergeWorkbenches,
  workbenchRemoval,
  type WorkbenchEntry,
  type WorkbenchRemoval,
} from "./workbench-registry";

/** Resolve the localized label for a built-in or plugin-contributed entry. */
function entryLabel(entry: WorkbenchEntry, t: ReturnType<typeof useTranslation>["t"]) {
  return entry.titleKey ? t(entry.titleKey) : entry.title ?? entry.ref;
}

/** Resolve the card summary; built-ins fall back to a localized default description. */
function entryDescription(
  entry: WorkbenchEntry,
  t: ReturnType<typeof useTranslation>["t"],
) {
  return entry.description ?? (entry.builtin ? t("workbench.hub.normalDescription") : undefined);
}

/** First glyph of the label, used as a fallback letter tile when no icon token exists. */
function letterTile(label: string) {
  const glyph = label.trim().charAt(0);
  return glyph ? glyph.toUpperCase() : "•";
}

function capabilityTags(entry: WorkbenchEntry) {
  return entry.capabilities.filter((capability) => capability.trim().length > 0);
}

/**
 * Mode mark: the orchestration mode ships its own node-topology logo; every
 * other mode keeps the letter tile until it provides one.
 */
function ModeMark({ entry, label }: { entry: WorkbenchEntry; label: string }) {
  if (isOrchestrationWorkbench(entry)) {
    return (
      <span className="workbench-hub-card-icon has-art" aria-hidden>
        <img
          className="workbench-hub-card-mark"
          src={orchestrationModeLogoUrl}
          alt=""
          draggable={false}
        />
      </span>
    );
  }
  return (
    <span className="workbench-hub-card-icon" aria-hidden>
      {letterTile(label)}
    </span>
  );
}

function WorkbenchHubDetail({
  entry,
  removal,
  confirming,
  removing,
  onClose,
  onUse,
  onRequestRemove,
  onConfirmRemove,
  onCancelConfirm,
}: {
  entry: WorkbenchEntry;
  /** How this mode can be taken away, or null when it is the built-in one. */
  removal: "uninstall" | "disable" | null;
  confirming: boolean;
  removing: boolean;
  onClose: () => void;
  onUse: () => void;
  onRequestRemove: () => void;
  onConfirmRemove: () => void;
  onCancelConfirm: () => void;
}) {
  const { t } = useTranslation();
  const label = entryLabel(entry, t);
  const description = entryDescription(entry, t);
  const tags = capabilityTags(entry);

  return portalOverlay(
    <OverlayBackdrop
      className="workbench-hub-backdrop"
      onClick={onClose}
    >
      <div
        className="workbench-hub-detail"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="workbench-hub-detail-head">
          <ModeMark entry={entry} label={label} />
          <div className="workbench-hub-detail-title-group">
            <h2 className="workbench-hub-detail-title">{label}</h2>
            {entry.pluginName ? (
              <span className="workbench-hub-detail-source">{entry.pluginName}</span>
            ) : null}
          </div>
        </div>

        {description ? (
          <p className="workbench-hub-detail-description">{description}</p>
        ) : null}

        {tags.length > 0 ? (
          <div className="workbench-hub-detail-tags">
            {tags.map((tag) => (
              <span key={tag} className="workbench-hub-tag">
                {tag}
              </span>
            ))}
          </div>
        ) : null}

        {confirming ? (
          <div className="workbench-hub-detail-confirm">
            <p className="workbench-hub-detail-confirm-text">
              {removal === "disable"
                ? t("workbench.hub.disableConfirm")
                : t("workbench.hub.uninstallConfirm")}
            </p>
            <div className="workbench-hub-detail-footer">
              <Button variant="ghost" onClick={onCancelConfirm} disabled={removing}>
                {t("workbench.hub.cancel")}
              </Button>
              <Button
                variant="ghost"
                className="workbench-hub-uninstall danger"
                onClick={onConfirmRemove}
                disabled={removing}
              >
                {removal === "disable"
                  ? t("workbench.hub.disable")
                  : t("workbench.hub.uninstall")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="workbench-hub-detail-footer">
            {removal ? (
              <Button
                variant="ghost"
                className="workbench-hub-uninstall danger"
                onClick={onRequestRemove}
              >
                {removal === "disable"
                  ? t("workbench.hub.disable")
                  : t("workbench.hub.uninstall")}
              </Button>
            ) : null}
            <span className="workbench-hub-detail-footer-actions">
              <Button variant="ghost" onClick={onClose}>
                {t("workbench.hub.cancel")}
              </Button>
              <Button variant="primary" onClick={onUse}>
                {t("workbench.hub.use")}
              </Button>
            </span>
          </div>
        )}
      </div>
    </OverlayBackdrop>,
  );
}

/**
 * Workbench hub: the host-side landing surface that lists every available
 * workbench (the built-in normal surface plus plugin-contributed ones) as a
 * card grid. Picking a card opens a detail dialog; "use" activates the
 * surface and returns to the chat route. A contributed mode can be taken away
 * from here: installed plugins are uninstalled, bundled ones are disabled and
 * drop out of the mode list (ADR 0241 keeps them in the build).
 */
export function WorkbenchHubPage() {
  const { t } = useTranslation();
  const pluginWorkbenches = useAppStore((s) => s.pluginWorkbenches);
  const plugins = useAppStore((s) => s.plugins);
  const setWorkbench = useAppStore((s) => s.setWorkbench);
  const setPage = useAppStore((s) => s.setPage);
  const refreshPlugins = useAppStore((s) => s.refreshPlugins);
  const refreshPluginWorkbenches = useAppStore((s) => s.refreshPluginWorkbenches);

  const entries = useMemo(
    () => mergeWorkbenches(pluginWorkbenches),
    [pluginWorkbenches],
  );
  const [activeRef, setActiveRef] = useState<string | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [menu, setMenu] = useState<{ ref: string; x: number; y: number } | null>(null);
  const active = entries.find((entry) => entry.ref === activeRef);
  const menuEntry = menu ? entries.find((entry) => entry.ref === menu.ref) : undefined;

  /**
   * How a contributed mode can be taken away: installed plugins are
   * uninstalled, bundled build plugins are disabled (ADR 0241 forbids
   * uninstalling them). The built-in normal mode cannot be removed at all.
   */
  const removalKind = (entry: WorkbenchEntry): WorkbenchRemoval => {
    if (!entry.pluginId) return null;
    return workbenchRemoval(plugins.find((item) => item.id === entry.pluginId));
  };

  const openDetail = (entry: WorkbenchEntry, confirming = false) => {
    setConfirmRemoval(confirming);
    setActiveRef(entry.ref);
  };

  const useWorkbench = (entry: WorkbenchEntry) => {
    setWorkbench(entry.ref);
    setPage(isOrchestrationWorkbench(entry) ? "orchestration" : "chat");
    setActiveRef(null);
  };

  const closeDetail = () => {
    setConfirmRemoval(false);
    setActiveRef(null);
  };

  const removeActive = async () => {
    if (!active?.pluginId) return;
    const kind = removalKind(active);
    if (!kind) return;
    const pluginId = active.pluginId;
    setRemoving(true);
    try {
      if (kind === "uninstall") await api.uninstallPlugin(pluginId);
      else await api.disablePlugin(pluginId);
      // Removing the mode that is currently active hands the app back to the
      // default surface instead of leaving a dangling preference behind.
      const state = useAppStore.getState();
      if (state.workbench.startsWith(`${pluginId}/`)) {
        state.setWorkbench(DEFAULT_WORKBENCH);
        state.setPage("chat");
      }
    } finally {
      await Promise.all([refreshPlugins(), refreshPluginWorkbenches()]);
      setRemoving(false);
      closeDetail();
    }
  };

  const openMenu = (entry: WorkbenchEntry, x: number, y: number) => {
    const width = 176;
    const height = entry.pluginId ? 132 : 88;
    setMenu({
      ref: entry.ref,
      x: Math.min(x, Math.max(8, window.innerWidth - width - 8)),
      y: Math.min(y, Math.max(8, window.innerHeight - height - 8)),
    });
  };

  return (
    <div className="route-surface route-page workbench-hub">
      <section className="workbench-hub-banner">
        <div className="workbench-hub-banner-text">
          <h1 className="workbench-hub-banner-title">{t("workbench.hub.title")}</h1>
          <p className="workbench-hub-banner-subtitle">{t("workbench.hub.subtitle")}</p>
        </div>
        <img
          className="workbench-hub-banner-art"
          src={hubBannerUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      </section>

      <div className="workbench-hub-grid">
        {entries.map((entry) => {
          const label = entryLabel(entry, t);
          const description = entryDescription(entry, t);
          const tags = capabilityTags(entry);
          return (
            <button
              key={entry.ref}
              type="button"
              className="workbench-hub-card"
              onClick={() => openDetail(entry)}
              onContextMenu={(event) => {
                event.preventDefault();
                openMenu(entry, event.clientX, event.clientY);
              }}
            >
              <span className="workbench-hub-card-top">
                <ModeMark entry={entry} label={label} />
                <span className="workbench-hub-card-title">{label}</span>
              </span>
              {description ? (
                <span className="workbench-hub-card-desc">{description}</span>
              ) : null}
              {tags.length > 0 ? (
                <span className="workbench-hub-card-tags">
                  {tags.map((tag) => (
                    <span key={tag} className="workbench-hub-tag">
                      {tag}
                    </span>
                  ))}
                </span>
              ) : null}
              <span className="workbench-hub-card-action">{t("workbench.hub.use")}</span>
            </button>
          );
        })}
      </div>

      {menu && menuEntry
        ? portalOverlay(
            <div
              className="workbench-hub-menu-backdrop"
              onMouseDown={() => setMenu(null)}
              onContextMenu={(event) => {
                event.preventDefault();
                setMenu(null);
              }}
            >
              <div
                className="workbench-hub-menu"
                role="menu"
                style={{ left: menu.x, top: menu.y }}
                onMouseDown={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="workbench-hub-menu-item"
                  onClick={() => {
                    setMenu(null);
                    useWorkbench(menuEntry);
                  }}
                >
                  {t("workbench.hub.use")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="workbench-hub-menu-item"
                  onClick={() => {
                    setMenu(null);
                    openDetail(menuEntry);
                  }}
                >
                  {t("workbench.hub.menuDetails")}
                </button>
                {menuEntry.pluginId ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="workbench-hub-menu-item danger"
                    onClick={() => {
                      setMenu(null);
                      openDetail(menuEntry, true);
                    }}
                  >
                    {t("workbench.hub.menuRemove")}
                  </button>
                ) : null}
              </div>
            </div>,
          )
        : null}

      {active ? (
        <WorkbenchHubDetail
          entry={active}
          removal={removalKind(active)}
          confirming={confirmRemoval}
          removing={removing}
          onClose={closeDetail}
          onUse={() => useWorkbench(active)}
          onRequestRemove={() => setConfirmRemoval(true)}
          onConfirmRemove={() => void removeActive()}
          onCancelConfirm={() => setConfirmRemoval(false)}
        />
      ) : null}
    </div>
  );
}
