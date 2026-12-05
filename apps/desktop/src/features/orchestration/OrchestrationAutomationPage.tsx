import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { OrchestrationAutomation, OrchestrationAutomationInput } from "@trail/shared";
import { IconClock, IconPencil, IconPlay, IconPlus, IconRefresh, IconTrash, IconZap } from "../../components/icons";
import { Button, Input, Panel, Select, Textarea, cx } from "../../components/ui";
import { api } from "../../lib/api";
import { useAppStore } from "../../stores/app-store";
import {
  OrchestrationEmpty,
  OrchestrationError,
  OrchestrationLoading,
  OrchestrationPageHeader,
  OrchestrationStatus,
  errorMessage,
  formatOrchestrationTime,
} from "./OrchestrationShared";
import { consumeOrchestrationCreate, peekOrchestrationCreate } from "./orchestration-intent";
import { useOrchestrationWorkspace } from "./useOrchestrationWorkspace";

function AutomationEditor({ automation, busy, save, cancel }: {
  automation?: OrchestrationAutomation;
  busy: boolean;
  save: (input: OrchestrationAutomationInput) => Promise<void>;
  cancel: () => void;
}) {
  const { t } = useTranslation();
  const showToast = useAppStore((state) => state.showToast);
  const [name, setName] = useState(automation?.name ?? "");
  const [description, setDescription] = useState(automation?.description ?? "");
  const [triggerExpr, setTriggerExpr] = useState(automation?.triggerExpr ?? "");
  const [status, setStatus] = useState(automation?.status ?? "active");
  const [enabled, setEnabled] = useState(automation?.enabled ?? true);
  const [action, setAction] = useState(JSON.stringify(automation?.actionJson ?? {}, null, 2));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const actionJson = JSON.parse(action) as OrchestrationAutomationInput["actionJson"];
      await save({ name: name.trim(), description: description.trim(), triggerExpr: triggerExpr.trim(), status, enabled, actionJson });
    } catch (cause) { showToast(errorMessage(cause), { variant: "error" }); }
  };
  return <form className="orchestration-editor" onSubmit={(event) => void submit(event)}>
    <div className="orchestration-section-head"><h2>{automation ? t("orchestration.automation.edit") : t("orchestration.automation.create")}</h2><Button variant="ghost" type="button" onClick={cancel}>{t("common.cancel")}</Button></div>
    <div className="orchestration-field-grid"><label><span>{t("orchestration.fields.name")}</span><Input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required autoFocus /></label><label><span>{t("orchestration.fields.triggerExpression")}</span><Input value={triggerExpr} onChange={(event) => setTriggerExpr(event.target.value)} placeholder={t("orchestration.automation.triggerPlaceholder")} /></label></div>
    <label><span>{t("orchestration.fields.description")}</span><Textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} maxLength={2000} /></label>
    <div className="orchestration-field-grid"><label><span>{t("orchestration.fields.status")}</span><Select value={status} onChange={(event) => setStatus(event.target.value)}><option value="active">{t("orchestration.entityStatus.active")}</option><option value="paused">{t("orchestration.entityStatus.paused")}</option><option value="draft">{t("orchestration.entityStatus.draft")}</option></Select></label><label className="orchestration-checkbox-field"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /><span>{t("orchestration.automation.enabled")}</span></label></div>
    <label><span>{t("orchestration.automation.action")}</span><Textarea className="orchestration-code-input" value={action} onChange={(event) => setAction(event.target.value)} rows={7} spellCheck={false} /></label>
    <div className="orchestration-editor-actions"><Button variant="ghost" type="button" onClick={cancel}>{t("common.cancel")}</Button><Button variant="primary" type="submit" disabled={busy || !name.trim()}>{busy ? t("common.saving") : t("common.save")}</Button></div>
  </form>;
}

/** Orchestration rules plus a direct route to Trail's full scheduled runner. */
export function OrchestrationAutomationPage() {
  const { t, i18n } = useTranslation();
  const { data, loading, error, refresh } = useOrchestrationWorkspace();
  const showToast = useAppStore((state) => state.showToast);
  const setPage = useAppStore((state) => state.setPage);
  const [editor, setEditor] = useState<OrchestrationAutomation | "new" | null>(() => peekOrchestrationCreate("automation") ? "new" : null);
  useEffect(() => { consumeOrchestrationCreate("automation"); }, []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = data.automations.find((item) => item.id === selectedId) ?? data.automations[0] ?? null;
  const runs = selected ? data.automationRuns.filter((item) => item.automationId === selected.id) : [];

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try { await action(); await refresh(); }
    catch (cause) { showToast(errorMessage(cause), { variant: "error" }); }
    finally { setBusy(false); }
  };
  const save = async (input: OrchestrationAutomationInput) => {
    setBusy(true);
    try {
      if (editor && editor !== "new") await api.orchestrationUpdateAutomation(editor.id, input);
      else { const result = await api.orchestrationCreateAutomation(input); setSelectedId(result.automation.id); }
      setEditor(null); await refresh();
    } catch (cause) { showToast(errorMessage(cause), { variant: "error" }); }
    finally { setBusy(false); }
  };

  return <div className="route-scroll orchestration-route"><div className="orchestration-page-frame">
    <OrchestrationPageHeader title={t("orchestration.automation.title")} description={t("orchestration.automation.subtitle")} actions={<>
      <Button variant="ghost" onClick={() => setPage("scheduled")}><IconClock size={14} aria-hidden />{t("orchestration.automation.openScheduled")}</Button>
      <Button variant="ghost" onClick={() => void refresh()}><IconRefresh size={14} aria-hidden />{t("orchestration.refresh")}</Button>
      <Button variant="primary" onClick={() => setEditor("new")}><IconPlus size={14} aria-hidden />{t("orchestration.automation.create")}</Button>
    </>} />
    <div className="orchestration-tip"><span aria-hidden /><p><strong>{t("orchestration.automation.tipTitle")}</strong>{t("orchestration.automation.tip")}</p></div>
    {error ? <OrchestrationError message={error} retry={() => void refresh()} /> : null}
    {loading ? <OrchestrationLoading /> : null}
    {!loading && !error && editor ? <Panel><AutomationEditor key={editor === "new" ? "new" : editor.id} automation={editor === "new" ? undefined : editor} busy={busy} save={save} cancel={() => setEditor(null)} /></Panel> : null}
    {!loading && !error && !editor && data.automations.length === 0 ? <Panel><OrchestrationEmpty title={t("orchestration.automation.empty")} description={t("orchestration.automation.emptyHint")} action={<Button variant="primary" onClick={() => setEditor("new")}>{t("orchestration.automation.create")}</Button>} /></Panel> : null}
    {!loading && !error && !editor && data.automations.length > 0 ? <div className="orchestration-automation-layout">
      <section className="orchestration-automation-list">{data.automations.map((automation) => <Panel key={automation.id} className={cx("orchestration-automation-card", selected?.id === automation.id && "active")}>
        <button type="button" className="orchestration-automation-main" onClick={() => setSelectedId(automation.id)}><span className="orchestration-automation-icon"><IconZap size={18} aria-hidden /></span><span><strong>{automation.name}</strong><small>{automation.description || t("orchestration.noDescription")}</small></span><span className={`orchestration-dot-status is-${automation.enabled ? "active" : "paused"}`}>{automation.enabled ? t("orchestration.automation.enabled") : t("orchestration.automation.disabled")}</span></button>
        <div className="orchestration-automation-meta"><span><code>{automation.triggerExpr || t("orchestration.triggers.manual")}</code></span><span>{formatOrchestrationTime(automation.updatedAt, i18n.language)}</span></div>
        <div className="orchestration-card-actions"><Button variant="primary" disabled={busy || !automation.enabled || automation.status !== "active"} onClick={() => void run(() => api.orchestrationTriggerAutomation(automation.id))}><IconPlay size={13} aria-hidden />{t("orchestration.run")}</Button><Button variant="ghost" disabled={busy} onClick={() => void run(() => api.orchestrationUpdateAutomation(automation.id, { enabled: !automation.enabled }))}>{automation.enabled ? t("orchestration.pause") : t("orchestration.activate")}</Button><Button variant="ghost" onClick={() => setEditor(automation)}><IconPencil size={13} aria-hidden />{t("orchestration.edit")}</Button><Button variant="ghost" className="danger" onClick={() => { if (window.confirm(t("orchestration.automation.deleteConfirm", { name: automation.name }))) void run(() => api.orchestrationDeleteAutomation(automation.id)); }}><IconTrash size={13} aria-hidden /></Button></div>
      </Panel>)}</section>
      {selected ? <Panel className="orchestration-runs-panel"><div className="orchestration-section-head"><div><h2>{t("orchestration.automation.runs")}</h2><p>{selected.name}</p></div></div>{runs.length === 0 ? <p className="orchestration-muted">{t("orchestration.automation.noRuns")}</p> : <div className="orchestration-run-table">{runs.map((runItem) => <div key={runItem.id}><span><strong>{runItem.id.slice(0, 8)}</strong><small>{formatOrchestrationTime(runItem.startedAt, i18n.language)}</small></span><OrchestrationStatus status={runItem.status} /><span>{formatOrchestrationTime(runItem.createdAt, i18n.language)}</span><span className="orchestration-run-error">{runItem.errorMessage || "—"}</span></div>)}</div>}</Panel> : null}
    </div> : null}
  </div></div>;
}
