import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { OrchestrationRole, OrchestrationTask } from "@trail/shared";
import { IconListChecks, IconPencil, IconPlay, IconPlus, IconRefresh, IconSearch, IconTrash } from "../../components/icons";
import { Button, Input, Panel, Select, Textarea, cx } from "../../components/ui";
import { useAppStore } from "../../stores/app-store";
import { api } from "../../lib/api";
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
import { fromTrailStatus, taskMatchesStatusTab, toUnifiedTaskStatus } from "./task-status";
import { useOrchestrationWorkspace } from "./useOrchestrationWorkspace";

const FILTERS = ["all", "todo", "running", "waiting_confirmation", "completed", "failed"] as const;

function TaskEditor({
  task,
  roles,
  busy,
  save,
  cancel,
}: {
  task?: OrchestrationTask;
  roles: OrchestrationRole[];
  busy: boolean;
  save: (input: { title: string; description: string; roleCode: string; riskLevel: string }) => Promise<void>;
  cancel: () => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [roleCode, setRoleCode] = useState(task?.roleCode ?? "");
  const [riskLevel, setRiskLevel] = useState(task?.riskLevel ?? "low");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    await save({ title: title.trim(), description: description.trim(), roleCode, riskLevel });
  };
  return (
    <form className="orchestration-editor" onSubmit={(event) => void submit(event)}>
      <div className="orchestration-section-head">
        <h2>{task ? t("orchestration.tasks.edit") : t("orchestration.tasks.create")}</h2>
        <Button variant="ghost" type="button" onClick={cancel}>{t("common.cancel")}</Button>
      </div>
      <label>
        <span>{t("orchestration.fields.title")}</span>
        <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required autoFocus />
      </label>
      <label>
        <span>{t("orchestration.fields.description")}</span>
        <Textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={5} maxLength={2000} />
      </label>
      <div className="orchestration-field-grid">
        <label>
          <span>{t("orchestration.fields.role")}</span>
          <Select value={roleCode} onChange={(event) => setRoleCode(event.target.value)}>
            <option value="">{t("orchestration.fields.unassigned")}</option>
            {roles.map((role) => <option key={role.code} value={role.code}>{role.name}</option>)}
          </Select>
        </label>
        <label>
          <span>{t("orchestration.fields.risk")}</span>
          <Select value={riskLevel} onChange={(event) => setRiskLevel(event.target.value)}>
            {["low", "medium", "high", "critical"].map((risk) => (
              <option key={risk} value={risk}>{t(`orchestration.risk.${risk}`)}</option>
            ))}
          </Select>
        </label>
      </div>
      <div className="orchestration-editor-actions">
        <Button variant="ghost" type="button" onClick={cancel}>{t("common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={busy || !title.trim()}>
          {busy ? t("common.saving") : t("common.save")}
        </Button>
      </div>
    </form>
  );
}

/** Native task center backed by orchestration_tasks and approval gates. */
export function OrchestrationTasksPage() {
  const { t, i18n } = useTranslation();
  const { data, loading, error, refresh } = useOrchestrationWorkspace();
  const showToast = useAppStore((state) => state.showToast);
  const selectSession = useAppStore((state) => state.selectSession);
  const newSession = useAppStore((state) => state.newSession);
  const sendPrompt = useAppStore((state) => state.sendPrompt);
  const setPage = useAppStore((state) => state.setPage);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<OrchestrationTask | "new" | null>(() => peekOrchestrationCreate("tasks") ? "new" : null);
  useEffect(() => { consumeOrchestrationCreate("tasks"); }, []);
  const [busy, setBusy] = useState(false);

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return data.tasks.filter((task) => {
      if (!taskMatchesStatusTab(fromTrailStatus(task.status), filter === "all" ? null : filter)) return false;
      if (!needle) return true;
      return `${task.title} ${task.description} ${task.roleCode}`.toLocaleLowerCase().includes(needle);
    });
  }, [data.tasks, filter, query]);

  useEffect(() => {
    if (selectedId && data.tasks.some((task) => task.id === selectedId)) return;
    setSelectedId(visible[0]?.id ?? null);
  }, [data.tasks, selectedId, visible]);

  const selected = data.tasks.find((task) => task.id === selectedId) ?? null;
  const relatedApprovals = selected
    ? data.approvals.filter((approval) => approval.taskId === selected.id)
    : [];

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

  const save = async (input: { title: string; description: string; roleCode: string; riskLevel: string }) => {
    setBusy(true);
    try {
      if (editor && editor !== "new") await api.orchestrationUpdateTask(editor.id, input);
      else {
        const result = await api.orchestrationCreateTask({ ...input, source: "console" });
        setSelectedId(result.task.id);
      }
      setEditor(null);
      await refresh();
    } catch (cause) {
      showToast(errorMessage(cause), { variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const openSession = async () => {
    if (!selected) return;
    await run(async () => {
      const linked = await api.orchestrationTaskSession(selected.id);
      if (linked.sessionId) {
        await selectSession(linked.sessionId);
        setPage("chat");
        return;
      }
      const brief = selected.description
        ? `${selected.title}\n\n${selected.description}`
        : selected.title;
      await newSession();
      const sessionId = useAppStore.getState().activeSessionId;
      if (sessionId) {
        await api.orchestrationBindTaskSession(selected.id, sessionId, selected.roleCode);
        await sendPrompt(brief, undefined, sessionId, (acceptedId) => {
          if (acceptedId && acceptedId !== sessionId) {
            void api.orchestrationBindTaskSession(selected.id, acceptedId, selected.roleCode);
          }
        });
      }
      await setPage("chat");
    });
  };

  return (
    <div className="route-scroll orchestration-route">
      <div className="orchestration-page-frame">
        <OrchestrationPageHeader
          title={t("orchestration.tasks.title")}
          description={t("orchestration.tasks.subtitle")}
          actions={<>
            <Button variant="ghost" disabled={loading} onClick={() => void refresh()}><IconRefresh size={14} aria-hidden />{t("orchestration.refresh")}</Button>
            <Button variant="primary" onClick={() => setEditor("new")}><IconPlus size={14} aria-hidden />{t("orchestration.tasks.create")}</Button>
          </>}
        />
        <div className="orchestration-toolbar">
          <div className="orchestration-tabs" role="tablist" aria-label={t("orchestration.tasks.filter")}>
            {FILTERS.map((item) => (
              <button key={item} type="button" role="tab" aria-selected={filter === item} className={cx(filter === item && "active")} onClick={() => setFilter(item)}>
                {t(`orchestration.filters.${item}`)}
              </button>
            ))}
          </div>
          <label className="orchestration-search">
            <IconSearch size={15} aria-hidden />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("orchestration.tasks.search")} />
          </label>
        </div>
        {error ? <OrchestrationError message={error} retry={() => void refresh()} /> : null}
        {loading ? <OrchestrationLoading /> : null}
        {!loading && !error && editor ? (
          <Panel>
            <TaskEditor key={editor === "new" ? "new" : editor.id} task={editor === "new" ? undefined : editor} roles={data.roles} busy={busy} save={save} cancel={() => setEditor(null)} />
          </Panel>
        ) : null}
        {!loading && !error && !editor && data.tasks.length === 0 ? (
          <Panel><OrchestrationEmpty title={t("orchestration.tasks.empty")} description={t("orchestration.tasks.emptyHint")} action={<Button variant="primary" onClick={() => setEditor("new")}>{t("orchestration.tasks.create")}</Button>} /></Panel>
        ) : null}
        {!loading && !error && !editor && data.tasks.length > 0 ? (
          <div className="orchestration-split-workspace">
            <section className="orchestration-record-list" aria-label={t("orchestration.tasks.title")}>
              {visible.map((task) => (
                <button key={task.id} type="button" className={cx("orchestration-record-card", selectedId === task.id && "active")} onClick={() => setSelectedId(task.id)}>
                  <span className="orchestration-record-top"><strong>{task.title}</strong><OrchestrationStatus status={task.status} /></span>
                  <span className="orchestration-record-description">{task.description || t("orchestration.noDescription")}</span>
                  <span className="orchestration-record-meta">
                    <span>{task.roleCode || t("orchestration.fields.unassigned")}</span>
                    <span>{formatOrchestrationTime(task.updatedAt, i18n.language)}</span>
                  </span>
                </button>
              ))}
              {visible.length === 0 ? <OrchestrationEmpty title={t("orchestration.noMatches")} description={t("orchestration.noMatchesHint")} /> : null}
            </section>
            <Panel className="orchestration-detail-panel">
              {selected ? <>
                <div className="orchestration-detail-heading">
                  <span className="orchestration-detail-icon"><IconListChecks size={21} aria-hidden /></span>
                  <div><h2>{selected.title}</h2><p>{selected.id}</p></div>
                  <OrchestrationStatus status={selected.status} />
                </div>
                <p className="orchestration-detail-description">{selected.description || t("orchestration.noDescription")}</p>
                <dl className="orchestration-detail-grid">
                  <div><dt>{t("orchestration.fields.role")}</dt><dd>{selected.roleCode || "—"}</dd></div>
                  <div><dt>{t("orchestration.fields.risk")}</dt><dd>{t(`orchestration.risk.${selected.riskLevel}`, { defaultValue: selected.riskLevel })}</dd></div>
                  <div><dt>{t("orchestration.fields.source")}</dt><dd>{selected.source}</dd></div>
                  <div><dt>{t("orchestration.fields.updated")}</dt><dd>{formatOrchestrationTime(selected.updatedAt, i18n.language)}</dd></div>
                </dl>
                <div className="orchestration-detail-actions">
                  <Button variant="primary" disabled={busy} onClick={() => void openSession()}><IconPlay size={14} aria-hidden />{t("orchestration.tasks.openSession")}</Button>
                  <Button variant="ghost" onClick={() => setEditor(selected)}><IconPencil size={14} aria-hidden />{t("orchestration.edit")}</Button>
                  <Button variant="ghost" className="danger" disabled={busy} onClick={() => {
                    if (window.confirm(t("orchestration.tasks.deleteConfirm", { title: selected.title }))) {
                      void run(() => api.orchestrationDeleteTask(selected.id));
                    }
                  }}><IconTrash size={14} aria-hidden />{t("orchestration.delete")}</Button>
                </div>
                <section className="orchestration-approval-section">
                  <h3>{t("orchestration.tasks.approvals")}</h3>
                  {relatedApprovals.length === 0 ? <p>{t("orchestration.tasks.noApprovals")}</p> : relatedApprovals.map((approval) => (
                    <div key={approval.id} className="orchestration-approval-row">
                      <div><strong>{approval.channel}</strong><span>{approval.status} · {formatOrchestrationTime(approval.createdAt, i18n.language)}</span></div>
                      {approval.status === "pending" ? <div>
                        <Button variant="ghost" disabled={busy} onClick={() => void run(() => api.orchestrationDecideApproval(approval.id, "rejected"))}>{t("orchestration.reject")}</Button>
                        <Button variant="primary" disabled={busy} onClick={() => void run(() => api.orchestrationDecideApproval(approval.id, "approved"))}>{t("orchestration.approve")}</Button>
                      </div> : null}
                    </div>
                  ))}
                </section>
              </> : <OrchestrationEmpty title={t("orchestration.tasks.select")} description={t("orchestration.tasks.selectHint")} />}
            </Panel>
          </div>
        ) : null}
      </div>
    </div>
  );
}
