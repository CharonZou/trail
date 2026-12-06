import { useTranslation } from "react-i18next";
import { useAppStore } from "../../stores/app-store";
import {
  ORCHESTRATION_WORKBENCH_REF,
  isOrchestrationWorkbench,
  mergeWorkbenches,
} from "../workbench/workbench-registry";

/**
 * Xiao V floating front-desk assistant. A persistent corner entry that opens the
 * orchestration command board from any surface; hidden once the user is already
 * inside orchestration mode so it does not duplicate the board's own console.
 */
export function OrchestrationCompanionFab() {
  const { t } = useTranslation();
  const page = useAppStore((state) => state.page);
  const workbench = useAppStore((state) => state.workbench);
  const pluginWorkbenches = useAppStore((state) => state.pluginWorkbenches);

  const entry = mergeWorkbenches(pluginWorkbenches).find(
    (item) => item.ref === ORCHESTRATION_WORKBENCH_REF,
  );
  const inOrchestration =
    !!entry && isOrchestrationWorkbench(entry) && workbench === entry.ref;
  if (page === "settings" || inOrchestration) return null;

  const openCommandBoard = () => {
    const state = useAppStore.getState();
    state.setWorkbench(entry?.ref ?? ORCHESTRATION_WORKBENCH_REF);
    state.setPage("orchestration");
  };

  return (
    <button
      type="button"
      className="orchestration-companion-fab"
      onClick={openCommandBoard}
      title={t("orchestration.board.companionHint")}
      aria-label={t("orchestration.board.companion")}
    >
      <span className="orchestration-companion-avatar" aria-hidden>
        <svg viewBox="0 0 48 48" width="30" height="30" role="img">
          <circle cx="14" cy="15" r="6" fill="currentColor" opacity="0.85" />
          <circle cx="34" cy="15" r="6" fill="currentColor" opacity="0.85" />
          <circle cx="24" cy="26" r="14" fill="currentColor" />
          <circle cx="19" cy="24" r="2.2" fill="#fff" />
          <circle cx="29" cy="24" r="2.2" fill="#fff" />
          <ellipse cx="24" cy="30" rx="3" ry="2.2" fill="#fff" opacity="0.9" />
        </svg>
      </span>
      <span className="orchestration-companion-label">
        <strong>{t("orchestration.board.companion")}</strong>
        <small>{t("orchestration.board.companionHint")}</small>
      </span>
    </button>
  );
}
