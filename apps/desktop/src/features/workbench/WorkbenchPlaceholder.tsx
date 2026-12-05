import { useTranslation } from "react-i18next";
import type { WorkbenchEntry } from "./workbench-registry";

/**
 * Placeholder surface shown for a plugin-contributed workbench until its own
 * entry view is mounted by the host. The switcher and registry are host-side;
 * the real workbench UI ships inside the plugin.
 */
export function WorkbenchPlaceholder({ entry }: { entry?: WorkbenchEntry }) {
  const { t } = useTranslation();
  const title = entry?.title ?? t("workbench.orchestrationTitle");
  return (
    <div className="route-surface route-page workbench-placeholder">
      <div className="workbench-placeholder-inner">
        <div className="workbench-placeholder-badge" aria-hidden />
        <h1 className="workbench-placeholder-title">{title}</h1>
        <p className="workbench-placeholder-hint">
          {t("workbench.orchestrationHint")}
        </p>
      </div>
    </div>
  );
}
