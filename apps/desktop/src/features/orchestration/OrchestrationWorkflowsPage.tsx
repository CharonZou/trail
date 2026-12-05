import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { OrchestrationWorkflow, OrchestrationWorkflowInput } from "@trail/shared";
import { IconPencil, IconPlay, IconPlus, IconRefresh, IconSearch, IconTrash, IconWorkflow } from "../../components/icons";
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

function WorkflowEditor({
  workflow,
  busy,
  save,
  cancel,
}: {
  workflow?: OrchestrationWorkflow;
  busy: boolean;
  save: (input: OrchestrationWorkflowInput) => Promise<void>;
  cancel: () => void;
}) {
  const { t } = useTranslation();
  const showToast = useAppStore((state) => state.showToast);
  const [name, setName] = useState(workflow?.name ?? "");
  const [description, setDescription] = useState(workflow?.description ?? "");
  const [triggerType, setTriggerType] = useState(workflow?.triggerType ?? "manual");
  const [status, setStatus] = useState(workflow?.status ?? "active");
  const [nodes, setNodes] = useState(JSON.stringify(workflow?.nodesJson ?? [], null, 2));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const nodesJson = JSON.parse(nodes) as OrchestrationWorkflowInput["nodesJson"];
      if (!Array.isArray(nodesJson)) throw new Error(t("orchestration.workflows.nodesError"));
      await save({ name: name.trim(), description: description.trim(), triggerType, status, nodesJson });
    } catch (cause) {
      showToast(errorMessage(cause), { variant: "error" });
    }
  };

  return (
    <form className="orchestration-editor" onSubmit={(event) => void submit(event)}>
      <div className="orchestration-section-head">
        <h2>{workflow ? t("orchestration.workflows.edit") : t("orchestration.workflows.create")}</h2>
        <Button variant="ghost" type="button" onClick={cancel}>{t("common.cancel")}</Button>
      </div>
      <div className="orchestration-field-grid">
        <label><span>{t("orchestration.fields.name")}</span><Input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required autoFocus /></label>
        <label><span>{t("orchestration.fields.trigger")}</span><Select value={triggerType} onChange={(event) => setTriggerType(event.target.value)}>
          <option value="manual">{t("orchestration.triggers.manual")}</option>
          <option value="schedule">{t("orchestration.triggers.schedule")}</option>
          <option value="webhook">{t("orchestration.triggers.webhook")}</option>
        </Select></label>
      </div>
      <label><span>{t("orchestration.fields.description")}</span><Textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} maxLength={2000} /></label>
      <div className="orchestration-field-grid">
        <label><span>{t("orchestration.fields.status")}</span><Select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="active">{t("orchestration.entityStatus.active")}</option>
          <option value="paused">{t("orchestration.entityStatus.paused")}</option>
          <option value="draft">{t("orchestration.entityStatus.draft")}</option>
        </Select></label>
      </div>
      <label><span>{t("orchestration.workflows.nodes")}</span><Textarea className="orchestration-code-input" value={nodes} onChange={(event) => setNodes(event.target.value)} rows={8} spellCheck={false} /></label>
      <div className="orchestration-editor-actions"><Button variant="ghost" type="button" onClick={cancel}>{t("common.cancel")}</Button><Button variant="primary" type="submit" disabled={busy || !name.trim()}>{busy ? t("common.saving") : t("common.save")}</Button></div>
    </form>
  );
}

function nodeLabels(workflow: OrchestrationWorkflow): string[] {
  if (!Array.isArray(workflow.nodesJson)) return [];
  return workflow.nodesJson.map((node, index) => {
    if (typeof node === "string") return node;
    if (node && typeof node === "object" && !Array.isArray(node)) {
      const record = node as Record<string, unknown>;
      return String(record.label ?? record.name ?? record.type ?? `${index + 1}`);
    }
    return `${index + 1}`;
  });
}

/** Workflow cards, graph summary and runs — all rendered by Trail. */
export function OrchestrationWorkflowsPage() {
  const { t, i18n } = useTranslation();
  const { data, loading, error, refresh } = useOrchestrationWorkspace();
  const showToast = useAppStore((state) => state.showToast);
  const [editor, setEditor] = useState<OrchestrationWorkflow | "new" | null>(() => peekOrchestrationCreate("workflows") ? "new" : null);
  useEffect(() => { consumeOrchestrationCreate("workflows"); }, []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  const visible = data.workflows.filter((workflow) =>
    `${workflow.name} ${workflow.description}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const selected = data.workflows.find((workflow) => workflow.id === selectedId) ?? visible[0] ?? null;
  const runs = selected ? data.workflowRuns.filter((run) => run.workflowId === selected.id) : [];

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await refresh();
    } catch (cause) {
      showToast(errorMessage(cause), { variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const save = async (input: OrchestrationWorkflowInput) => {
    setBusy(true);
    try {
      if (editor && editor !== "new") await api.orchestrationUpdateWorkflow(editor.id, input);
      else {
        const result = await api.orchestrationCreateWorkflow(input);
        setSelectedId(result.workflow.id);
      }
      setEditor(null);
      await refresh();
    } catch (cause) {
      showToast(errorMessage(cause), { variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="route-scroll orchestration-route"><div className="orchestration-page-frame">
      <OrchestrationPageHeader title={t("orchestration.workflows.title")} description={t("orchestration.workflows.subtitle")} actions={<>
        <Button variant="ghost" onClick={() => void refresh()}><IconRefresh size={14} aria-hidden />{t("orchestration.refresh")}</Button>
        <Button variant="primary" onClick={() => setEditor("new")}><IconPlus size={14} aria-hidden />{t("orchestration.workflows.create")}</Button>
      </>} />
      <div className="orchestration-tip"><span aria-hidden /><p><strong>{t("orchestration.workflows.tipTitle")}</strong>{t("orchestration.workflows.tip")}</p></div>
      <div className="orchestration-toolbar"><div className="orchestration-toolbar-spacer" /><label className="orchestration-search"><IconSearch size={15} aria-hidden /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("orchestration.workflows.search")} /></label></div>
      {error ? <OrchestrationError message={error} retry={() => void refresh()} /> : null}
      {loading ? <OrchestrationLoading /> : null}
      {!loading && !error && editor ? <Panel><WorkflowEditor key={editor === "new" ? "new" : editor.id} workflow={editor === "new" ? undefined : editor} busy={busy} save={save} cancel={() => setEditor(null)} /></Panel> : null}
      {!loading && !error && !editor && data.workflows.length === 0 ? <Panel><OrchestrationEmpty title={t("orchestration.workflows.empty")} description={t("orchestration.workflows.emptyHint")} action={<Button variant="primary" onClick={() => setEditor("new")}>{t("orchestration.workflows.create")}</Button>} /></Panel> : null}
      {!loading && !error && !editor && data.workflows.length > 0 ? <>
        <div className="orchestration-workflow-grid">
          {visible.map((workflow, index) => {
            const labels = nodeLabels(workflow);
            return <Panel key={workflow.id} className={cx("orchestration-workflow-card", selected?.id === workflow.id && "active")}>
              <button type="button" className="orchestration-workflow-card-main" onClick={() => setSelectedId(workflow.id)}>
                <span className={`orchestration-workflow-icon tone-${index % 5}`}><IconWorkflow size={21} aria-hidden /></span>
                <span className="orchestration-record-top"><strong>{workflow.name}</strong><span className={`orchestration-dot-status is-${workflow.status}`}>{t(`orchestration.entityStatus.${workflow.status}`, { defaultValue: workflow.status })}</span></span>
                <span className="orchestration-record-description">{workflow.description || t("orchestration.noDescription")}</span>
                <span className="orchestration-node-flow">
                  {labels.length ? labels.slice(0, 4).map((label, nodeIndex) => <span key={`${label}-${nodeIndex}`}><i>{nodeIndex + 1}</i>{label}</span>) : <span><i>0</i>{t("orchestration.workflows.noNodes")}</span>}
                </span>
                <span className="orchestration-record-meta"><span>{t(`orchestration.triggers.${workflow.triggerType}`, { defaultValue: workflow.triggerType })}</span><span>{formatOrchestrationTime(workflow.updatedAt, i18n.language)}</span></span>
              </button>
              <div className="orchestration-card-actions">
                <Button variant="primary" disabled={busy || workflow.status !== "active"} onClick={() => void run(() => api.orchestrationTriggerWorkflow(workflow.id))}><IconPlay size={13} aria-hidden />{t("orchestration.run")}</Button>
                <Button variant="ghost" onClick={() => setEditor(workflow)}><IconPencil size={13} aria-hidden />{t("orchestration.edit")}</Button>
                <Button variant="ghost" className="danger" disabled={busy} onClick={() => { if (window.confirm(t("orchestration.workflows.deleteConfirm", { name: workflow.name }))) void run(() => api.orchestrationDeleteWorkflow(workflow.id)); }}><IconTrash size={13} aria-hidden /></Button>
              </div>
            </Panel>;
          })}
        </div>
        {visible.length === 0 ? <OrchestrationEmpty title={t("orchestration.noMatches")} description={t("orchestration.noMatchesHint")} /> : null}
        {selected ? <Panel className="orchestration-runs-panel"><div className="orchestration-section-head"><div><h2>{t("orchestration.workflows.runs")}</h2><p>{selected.name}</p></div></div>
          {runs.length === 0 ? <p className="orchestration-muted">{t("orchestration.workflows.noRuns")}</p> : <div className="orchestration-run-table">{runs.map((runItem) => <div key={runItem.id}><span><strong>{runItem.id.slice(0, 8)}</strong><small>{runItem.triggerSource}</small></span><OrchestrationStatus status={runItem.status} /><span>{formatOrchestrationTime(runItem.createdAt, i18n.language)}</span><span className="orchestration-run-error">{runItem.errorMessage || "—"}</span></div>)}</div>}
        </Panel> : null}
      </> : null}
    </div></div>
  );
}
