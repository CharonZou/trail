import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { IconActivity, IconRefresh } from "../../components/icons";
import { Badge, Button, Panel, cx } from "../../components/ui";
import { fromTrailStatus, toUnifiedTaskStatus } from "./task-status";
import "./orchestration.css";

export function OrchestrationPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="orchestration-page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions ? <div className="orchestration-page-actions">{actions}</div> : null}
    </header>
  );
}

export function OrchestrationLoading() {
  const { t } = useTranslation();
  return (
    <div className="orchestration-loading" role="status">
      <span className="orchestration-spinner" aria-hidden />
      <span>{t("common.loading")}</span>
    </div>
  );
}

export function OrchestrationError({ message, retry }: { message: string; retry: () => void }) {
  const { t } = useTranslation();
  return (
    <Panel className="orchestration-error">
      <div role="alert">
        <strong>{t("orchestration.loadError")}</strong>
        <p>{message}</p>
      </div>
      <Button variant="ghost" onClick={retry}>
        <IconRefresh size={14} aria-hidden />
        {t("orchestration.retry")}
      </Button>
    </Panel>
  );
}

export function OrchestrationEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="orchestration-empty">
      <span className="orchestration-empty-icon" aria-hidden>
        <IconActivity size={24} />
      </span>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function OrchestrationStatus({ status }: { status: string }) {
  const { t } = useTranslation();
  const unified = toUnifiedTaskStatus(fromTrailStatus(status));
  return (
    <Badge className={cx("orchestration-status", `is-${unified}`)}>
      {t(`orchestration.status.${unified}`, { defaultValue: status })}
    </Badge>
  );
}

export function formatOrchestrationTime(value: string | null | undefined, locale: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
