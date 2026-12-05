import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { OrchestrationRole, OrchestrationRoleInput } from "@trail/shared";
import { IconBot, IconPencil, IconPlus, IconRefresh, IconSearch, IconTrash } from "../../components/icons";
import { Button, Input, Panel, Select, cx } from "../../components/ui";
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

function RoleEditor({
  role,
  busy,
  save,
  cancel,
}: {
  role?: OrchestrationRole;
  busy: boolean;
  save: (input: OrchestrationRoleInput) => Promise<void>;
  cancel: () => void;
}) {
  const { t } = useTranslation();
  const [code, setCode] = useState(role?.code ?? "");
  const [name, setName] = useState(role?.name ?? "");
  const [department, setDepartment] = useState(role?.department ?? "");
  const [positionCode, setPositionCode] = useState(role?.positionCode ?? "");
  const [modelName, setModelName] = useState(role?.modelName ?? "");
  const [status, setStatus] = useState(role?.status ?? "active");
  const [autonomyLevel, setAutonomyLevel] = useState(role?.autonomyLevel ?? "approval_for_all");
  return (
    <form className="orchestration-editor" onSubmit={(event) => {
      event.preventDefault();
      if (code.trim() && name.trim()) void save({ code: code.trim(), name: name.trim(), department: department.trim(), positionCode: positionCode.trim(), modelName: modelName.trim(), status, autonomyLevel });
    }}>
      <div className="orchestration-section-head"><h2>{role ? t("orchestration.bots.edit") : t("orchestration.bots.create")}</h2><Button variant="ghost" type="button" onClick={cancel}>{t("common.cancel")}</Button></div>
      <div className="orchestration-field-grid">
        <label><span>{t("orchestration.fields.name")}</span><Input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required autoFocus /></label>
        <label><span>{t("orchestration.fields.code")}</span><Input value={code} onChange={(event) => setCode(event.target.value)} maxLength={64} required disabled={Boolean(role)} /></label>
        <label><span>{t("orchestration.fields.department")}</span><Input value={department} onChange={(event) => setDepartment(event.target.value)} maxLength={120} /></label>
        <label><span>{t("orchestration.fields.position")}</span><Input value={positionCode} onChange={(event) => setPositionCode(event.target.value)} maxLength={64} /></label>
        <label><span>{t("orchestration.fields.model")}</span><Input value={modelName} onChange={(event) => setModelName(event.target.value)} placeholder={t("orchestration.bots.modelPlaceholder")} /></label>
        <label><span>{t("orchestration.fields.autonomy")}</span><Select value={autonomyLevel} onChange={(event) => setAutonomyLevel(event.target.value)}>
          <option value="approval_for_all">{t("orchestration.autonomy.approval_for_all")}</option>
          <option value="approval_for_risky">{t("orchestration.autonomy.approval_for_risky")}</option>
          <option value="full_auto">{t("orchestration.autonomy.full_auto")}</option>
        </Select></label>
        <label><span>{t("orchestration.fields.status")}</span><Select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="active">{t("orchestration.entityStatus.active")}</option><option value="paused">{t("orchestration.entityStatus.paused")}</option><option value="draft">{t("orchestration.entityStatus.draft")}</option>
        </Select></label>
      </div>
      <div className="orchestration-editor-actions"><Button variant="ghost" type="button" onClick={cancel}>{t("common.cancel")}</Button><Button variant="primary" type="submit" disabled={busy || !code.trim() || !name.trim()}>{busy ? t("common.saving") : t("common.save")}</Button></div>
    </form>
  );
}

/** BOT roster and proactive-agent policy, owned by Trail's role/task domain. */
export function OrchestrationBotsPage() {
  const { t, i18n } = useTranslation();
  const { data, loading, error, refresh } = useOrchestrationWorkspace();
  const showToast = useAppStore((state) => state.showToast);
  const setPage = useAppStore((state) => state.setPage);
  const [editor, setEditor] = useState<OrchestrationRole | "new" | null>(() => peekOrchestrationCreate("bots") ? "new" : null);
  useEffect(() => { consumeOrchestrationCreate("bots"); }, []);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const visible = data.roles.filter((role) => `${role.name} ${role.code} ${role.department}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const selected = data.roles.find((role) => role.code === selectedCode) ?? visible[0] ?? null;
  const selectedTasks = selected ? data.tasks.filter((task) => task.roleCode === selected.code) : [];

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try { await action(); await refresh(); }
    catch (cause) { showToast(errorMessage(cause), { variant: "error" }); }
    finally { setBusy(false); }
  };
  const save = async (input: OrchestrationRoleInput) => {
    setBusy(true);
    try {
      if (editor && editor !== "new") await api.orchestrationUpdateRole(editor.code, input);
      else { const result = await api.orchestrationCreateRole(input); setSelectedCode(result.role.code); }
      setEditor(null);
      await refresh();
    } catch (cause) { showToast(errorMessage(cause), { variant: "error" }); }
    finally { setBusy(false); }
  };

  return <div className="route-scroll orchestration-route"><div className="orchestration-page-frame">
    <OrchestrationPageHeader title={t("orchestration.bots.title")} description={t("orchestration.bots.subtitle")} actions={<>
      <Button variant="ghost" onClick={() => void refresh()}><IconRefresh size={14} aria-hidden />{t("orchestration.refresh")}</Button>
      <Button variant="primary" onClick={() => setEditor("new")}><IconPlus size={14} aria-hidden />{t("orchestration.bots.create")}</Button>
    </>} />
    <div className="orchestration-toolbar"><div className="orchestration-bot-summary"><span><i className="is-online" />{t("orchestration.bots.active", { count: data.roles.filter((role) => role.status === "active").length })}</span><span>{t("orchestration.bots.total", { count: data.roles.length })}</span></div><label className="orchestration-search"><IconSearch size={15} aria-hidden /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("orchestration.bots.search")} /></label></div>
    {error ? <OrchestrationError message={error} retry={() => void refresh()} /> : null}
    {loading ? <OrchestrationLoading /> : null}
    {!loading && !error && editor ? <Panel><RoleEditor key={editor === "new" ? "new" : editor.code} role={editor === "new" ? undefined : editor} busy={busy} save={save} cancel={() => setEditor(null)} /></Panel> : null}
    {!loading && !error && !editor && data.roles.length === 0 ? <Panel><OrchestrationEmpty title={t("orchestration.bots.empty")} description={t("orchestration.bots.emptyHint")} action={<Button variant="primary" onClick={() => setEditor("new")}>{t("orchestration.bots.create")}</Button>} /></Panel> : null}
    {!loading && !error && !editor && data.roles.length > 0 ? <div className="orchestration-bots-layout">
      <section className="orchestration-bot-grid">
        {visible.map((role, index) => {
          const roleTasks = data.tasks.filter((task) => task.roleCode === role.code);
          return <button type="button" key={role.code} className={cx("orchestration-bot-card", selected?.code === role.code && "active")} onClick={() => setSelectedCode(role.code)}>
            <span className="orchestration-bot-card-head"><span className={`orchestration-avatar large tone-${index % 5}`}>{role.name.trim().charAt(0).toUpperCase() || <IconBot size={21} />}</span><span><strong>{role.name}</strong><small>{role.positionCode || role.code}</small></span><i className={role.status === "active" ? "is-online" : ""} /></span>
            <span className="orchestration-bot-department">{role.department || t("orchestration.bots.noDepartment")}</span>
            <span className="orchestration-bot-stats"><span><strong>{roleTasks.length}</strong>{t("orchestration.bots.taskCount")}</span><span><strong>{role.modelName || "—"}</strong>{t("orchestration.fields.model")}</span></span>
            <span className="orchestration-bot-footer"><span className={`orchestration-dot-status is-${role.status}`}>{t(`orchestration.entityStatus.${role.status}`, { defaultValue: role.status })}</span><span>{role.lastHeartbeatAt ? formatOrchestrationTime(role.lastHeartbeatAt, i18n.language) : t("orchestration.bots.notConnected")}</span></span>
          </button>;
        })}
      </section>
      {selected ? <Panel className="orchestration-bot-detail">
        <div className="orchestration-detail-heading"><span className="orchestration-detail-icon"><IconBot size={22} aria-hidden /></span><div><h2>{selected.name}</h2><p>{selected.code}</p></div><span className={`orchestration-dot-status is-${selected.status}`}>{t(`orchestration.entityStatus.${selected.status}`, { defaultValue: selected.status })}</span></div>
        <dl className="orchestration-detail-grid"><div><dt>{t("orchestration.fields.department")}</dt><dd>{selected.department || "—"}</dd></div><div><dt>{t("orchestration.fields.model")}</dt><dd>{selected.modelName || "—"}</dd></div><div><dt>{t("orchestration.fields.autonomy")}</dt><dd>{t(`orchestration.autonomy.${selected.autonomyLevel}`, { defaultValue: selected.autonomyLevel })}</dd></div><div><dt>{t("orchestration.bots.lastHeartbeat")}</dt><dd>{formatOrchestrationTime(selected.lastHeartbeatAt, i18n.language)}</dd></div></dl>
        <div className="orchestration-detail-actions"><Button variant="primary" disabled={busy} onClick={() => void run(() => api.orchestrationUpdateRole(selected.code, { status: selected.status === "active" ? "paused" : "active" }))}>{selected.status === "active" ? t("orchestration.pause") : t("orchestration.activate")}</Button><Button variant="ghost" onClick={() => setEditor(selected)}><IconPencil size={13} aria-hidden />{t("orchestration.edit")}</Button><Button variant="ghost" className="danger" onClick={() => { if (window.confirm(t("orchestration.bots.deleteConfirm", { name: selected.name }))) void run(() => api.orchestrationDeleteRole(selected.code)); }}><IconTrash size={13} aria-hidden />{t("orchestration.delete")}</Button></div>
        <section className="orchestration-approval-section"><div className="orchestration-section-head"><h3>{t("orchestration.bots.recentWork")}</h3><Button variant="ghost" onClick={() => setPage("tasks")}>{t("orchestration.viewAll")}</Button></div>{selectedTasks.length ? selectedTasks.slice(0, 5).map((task) => <div className="orchestration-simple-row" key={task.id}><span><strong>{task.title}</strong><small>{formatOrchestrationTime(task.updatedAt, i18n.language)}</small></span><OrchestrationStatus status={task.status} /></div>) : <p>{t("orchestration.bots.noWork")}</p>}</section>
      </Panel> : null}
    </div> : null}
    {!loading && !error && !editor && data.channels.length > 0 ? <Panel className="orchestration-channels-panel"><div className="orchestration-section-head"><div><h2>{t("orchestration.bots.channels")}</h2><p>{t("orchestration.bots.channelsHint")}</p></div></div><div className="orchestration-channel-list">{data.channels.map((channel) => <div key={channel.id}><span><strong>{channel.name}</strong><small>{channel.type} · {channel.defaultChatId || "—"}</small></span><span className={`orchestration-dot-status is-${channel.enabled ? "active" : "paused"}`}>{channel.enabled ? t("orchestration.entityStatus.active") : t("orchestration.entityStatus.paused")}</span></div>)}</div></Panel> : null}
  </div></div>;
}
