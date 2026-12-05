import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { OrchestrationTask } from "@trail/shared";
import {
  IconActivity,
  IconArrowUp,
  IconBot,
  IconCheck,
  IconChevronRight,
  IconCircleAlert,
  IconCircleCheck,
  IconClock,
  IconDatabase,
  IconListChecks,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconSettings,
  IconTarget,
  IconWorkflow,
  IconZap,
} from "../../components/icons";
import { Button } from "../../components/ui";
import { useAppStore } from "../../stores/app-store";
import {
  automationSuccessRate,
  buildOrchestrationSources,
  buildOrchestrationTrend,
} from "./dashboard-model";
import { requestOrchestrationCreate, type OrchestrationCreateTarget } from "./orchestration-intent";
import {
  OrchestrationError,
  OrchestrationLoading,
  OrchestrationStatus,
  errorMessage,
  formatOrchestrationTime,
} from "./OrchestrationShared";
import { fromTrailStatus, toUnifiedTaskStatus } from "./task-status";
import { useOrchestrationWorkspace } from "./useOrchestrationWorkspace";

function HomeCard({
  title,
  action,
  children,
  className = "",
  collapsible = false,
  collapsed = false,
  onToggle,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  collapsible?: boolean;
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  return (
    <section className={`orchestration-home-card ${className}`.trim()}>
      <div className="orchestration-home-card-head">
        {collapsible ? (
          <button type="button" className="orchestration-home-collapse" onClick={onToggle} aria-expanded={!collapsed}>
            <IconChevronRight size={13} className={collapsed ? "" : "is-open"} aria-hidden />
            <h2>{title}</h2>
          </button>
        ) : <h2>{title}</h2>}
        {action}
      </div>
      {!collapsed ? <div className="orchestration-home-card-body">{children}</div> : null}
    </section>
  );
}

function TrendChart({ points }: { points: ReturnType<typeof buildOrchestrationTrend> }) {
  const { t } = useTranslation();
  const maximum = Math.max(4, ...points.flatMap((point) => [point.created, point.completed, point.failed]));
  const coordinates = (key: "created" | "completed" | "failed") => points.map((point, index) => {
    const x = 26 + (index * 366) / Math.max(1, points.length - 1);
    const y = 126 - (point[key] / maximum) * 102;
    return `${x},${y}`;
  }).join(" ");
  return (
    <div className="orchestration-trend-chart">
      <div className="orchestration-chart-legend">
        <span><i className="is-created" />{t("orchestration.dashboard.created")}</span>
        <span><i className="is-completed" />{t("orchestration.dashboard.completed")}</span>
        <span><i className="is-failed" />{t("orchestration.dashboard.failed")}</span>
      </div>
      <svg viewBox="0 0 420 160" role="img" aria-label={t("orchestration.dashboard.trend")}>
        {[0, 1, 2, 3, 4].map((line) => <line key={line} x1="26" x2="398" y1={24 + line * 25.5} y2={24 + line * 25.5} className="orchestration-chart-grid" />)}
        <polyline points={coordinates("created")} className="orchestration-chart-line is-created" />
        <polyline points={coordinates("completed")} className="orchestration-chart-line is-completed" />
        <polyline points={coordinates("failed")} className="orchestration-chart-line is-failed" />
        {points.map((point, index) => <text key={point.key} x={26 + (index * 366) / Math.max(1, points.length - 1)} y="151" textAnchor="middle">{point.label}</text>)}
      </svg>
    </div>
  );
}

function SourceChart({ tasks }: { tasks: readonly OrchestrationTask[] }) {
  const { t } = useTranslation();
  const sources = buildOrchestrationSources(tasks);
  const total = tasks.length;
  const colors = { manual: "#7467e8", automation: "#e5a72f", agent: "#18a97b" };
  const labels = {
    manual: t("orchestration.dashboard.sourceManual"),
    automation: t("orchestration.dashboard.sourceAutomation"),
    agent: t("orchestration.dashboard.sourceAgent"),
  };
  let consumed = 0;
  return (
    <div className="orchestration-source-chart">
      <div className="orchestration-source-donut">
        <svg viewBox="0 0 120 120" role="img" aria-label={t("orchestration.dashboard.sourceDistribution")}>
          <circle cx="60" cy="60" r="43" className="orchestration-donut-track" />
          {total > 0 ? sources.map((source) => {
            const length = (source.count / total) * 270.18;
            const offset = consumed;
            consumed += length;
            return <circle key={source.id} cx="60" cy="60" r="43" fill="none" stroke={colors[source.id]} strokeWidth="12" strokeDasharray={`${length} ${270.18 - length}`} strokeDashoffset={-offset} transform="rotate(-90 60 60)" />;
          }) : null}
        </svg>
        <span><strong>{total}</strong><small>{t("orchestration.dashboard.totalTasks")}</small></span>
      </div>
      <div className="orchestration-source-legend">
        {sources.map((source) => <button type="button" key={source.id} onClick={() => useAppStore.getState().setPage("tasks")}>
          <span><i style={{ background: colors[source.id] }} />{labels[source.id]}</span>
          <strong>{total ? Math.round((source.count / total) * 100) : 0}% ({source.count})</strong>
        </button>)}
      </div>
    </div>
  );
}

/** EvoFlow home composition ported to Trail-owned routes, state and host data. */
export function OrchestrationDashboardPage() {
  const { t, i18n } = useTranslation();
  const { data, loading, error, refresh } = useOrchestrationWorkspace();
  const newSession = useAppStore((state) => state.newSession);
  const sendPrompt = useAppStore((state) => state.sendPrompt);
  const setPage = useAppStore((state) => state.setPage);
  const setSettingsTab = useAppStore((state) => state.setSettingsTab);
  const workspacePath = useAppStore((state) => state.workspace?.path ?? null);
  const modelId = useAppStore((state) => state.draftConfiguration?.modelId);
  const showToast = useAppStore((state) => state.showToast);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"workbench" | "overview">("workbench");
  const [liveCollapsed, setLiveCollapsed] = useState(true);
  const [todoTab, setTodoTab] = useState<"action" | "mine">("action");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modules, setModules] = useState({ composer: true, kpis: true, live: true, analytics: true, bottom: true });

  const statusOf = (task: OrchestrationTask) => toUnifiedTaskStatus(fromTrailStatus(task.status));
  const runningTasks = data.tasks.filter((task) => statusOf(task) === "running");
  const pendingTasks = data.tasks.filter((task) => ["pending", "waiting_confirmation", "queued"].includes(statusOf(task)));
  const pendingApprovals = data.approvals.filter((approval) => approval.status === "pending");
  const activeRoles = data.roles.filter((role) => role.status === "active");
  const trend = useMemo(() => buildOrchestrationTrend(data.tasks, new Date(), i18n.language), [data.tasks, i18n.language]);
  const successRate = automationSuccessRate(data.automationRuns);
  const hour = new Date().getHours();
  const greeting = t(hour < 12 ? "orchestration.dashboard.morning" : hour < 18 ? "orchestration.dashboard.afternoon" : "orchestration.dashboard.evening");
  const recentRuns = useMemo(() => [
    ...data.workflowRuns.map((run) => ({ ...run, kind: "workflow" as const, title: data.workflows.find((item) => item.id === run.workflowId)?.name ?? run.workflowId })),
    ...data.automationRuns.map((run) => ({ ...run, kind: "automation" as const, title: data.automations.find((item) => item.id === run.automationId)?.name ?? run.automationId })),
  ].sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, 5), [data.automationRuns, data.automations, data.workflowRuns, data.workflows]);

  const openCreate = (target: OrchestrationCreateTarget) => {
    requestOrchestrationCreate(target);
    setPage(target);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const content = prompt.trim();
    if (!content || busy) return;
    setBusy(true);
    try {
      await newSession({ projectPath: workspacePath });
      setPage("chat");
      const accepted = await sendPrompt(content);
      if (accepted) setPrompt("");
    } catch (cause) {
      showToast(errorMessage(cause), { variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const kpis = [
    { id: "pending", label: t("orchestration.dashboard.pending"), value: pendingTasks.length, hint: t("orchestration.dashboard.pendingHint"), icon: IconCircleCheck, tone: "violet", target: "tasks" as const },
    { id: "running", label: t("orchestration.dashboard.running"), value: runningTasks.length, hint: t("orchestration.dashboard.runningHint"), icon: IconPlay, tone: "blue", target: "tasks" as const },
    { id: "done", label: t("orchestration.dashboard.doneToday"), value: trend.at(-1)?.completed ?? 0, hint: t("orchestration.dashboard.doneHint"), icon: IconCircleCheck, tone: "green", target: "tasks" as const },
    { id: "alert", label: t("orchestration.dashboard.alerts"), value: data.tasks.filter((task) => statusOf(task) === "failed").length, hint: t("orchestration.dashboard.alertsHint"), icon: IconCircleAlert, tone: "red", target: "tasks" as const },
    { id: "automation", label: t("orchestration.dashboard.automationRate"), value: successRate === null ? "--" : `${successRate}%`, hint: t("orchestration.dashboard.automationRateHint"), icon: IconWorkflow, tone: "violet", target: "automation" as const },
  ];

  return (
    <div className="route-scroll orchestration-route">
      <div className="orchestration-home">
        <header className="orchestration-home-header">
          <div>
            <span className="orchestration-home-eyebrow"><IconActivity size={13} aria-hidden />{t("orchestration.nav.dashboard")}</span>
            <h1>{tab === "overview" ? t("orchestration.dashboard.orgOverview") : t("orchestration.dashboard.greetingWithTime", { greeting })}</h1>
            <p>{tab === "overview" ? t("orchestration.dashboard.orgOverviewHint") : t("orchestration.dashboard.commandSubtitle")}</p>
          </div>
          <div className="orchestration-home-header-actions">
            <div className="orchestration-home-tabseg" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "workbench"} className={tab === "workbench" ? "active" : ""} onClick={() => setTab("workbench")}>{t("orchestration.nav.dashboard")}</button>
              <button type="button" role="tab" aria-selected={tab === "overview"} className={tab === "overview" ? "active" : ""} onClick={() => setTab("overview")}>{t("orchestration.dashboard.overview")}</button>
            </div>
            {tab === "workbench" ? <Button variant="ghost" onClick={() => setSettingsOpen((value) => !value)} aria-expanded={settingsOpen}><IconSettings size={14} aria-hidden />{t("orchestration.dashboard.workbenchSettings")}</Button> : null}
          </div>
        </header>

        {error ? <OrchestrationError message={error} retry={() => void refresh()} /> : null}
        {loading && !error ? <OrchestrationLoading /> : null}

        {!loading && !error && settingsOpen && tab === "workbench" ? <section className="orchestration-home-settings" aria-label={t("orchestration.dashboard.workbenchSettings")}>
          {(["composer", "kpis", "live", "analytics", "bottom"] as const).map((key) => <label key={key}><input type="checkbox" checked={modules[key]} onChange={(event) => setModules((current) => ({ ...current, [key]: event.target.checked }))} />{t(`orchestration.dashboard.module.${key}`)}</label>)}
        </section> : null}

        {!loading && !error && tab === "overview" ? <section className="orchestration-org-overview">
          <div className="orchestration-org-summary"><span><strong>{data.departments.length}</strong>{t("orchestration.dashboard.departments")}</span><span><strong>{activeRoles.length}/{data.roles.length}</strong>{t("orchestration.dashboard.enabledBots")}</span><span><strong>{runningTasks.length}</strong>{t("orchestration.dashboard.running")}</span><span><strong>{pendingApprovals.length}</strong>{t("orchestration.dashboard.awaitingYou")}</span></div>
          <div className="orchestration-org-grid">
            {data.departments.map((department) => <HomeCard key={department.id} title={department.name} action={<span className="orchestration-home-muted">{data.roles.filter((role) => role.department === department.name).length} BOT</span>}>
              <div className="orchestration-org-roles">{data.roles.filter((role) => role.department === department.name).map((role, index) => <button type="button" key={role.code} onClick={() => setPage("bots")}><span className={`orchestration-avatar tone-${index % 5}`}>{role.name.charAt(0)}</span><span><strong>{role.name}</strong><small>{role.positionCode || role.code}</small></span><i className={role.status === "active" ? "is-online" : ""} /></button>)}</div>
            </HomeCard>)}
            {data.roles.filter((role) => !data.departments.some((department) => department.name === role.department)).map((role, index) => <button type="button" className="orchestration-org-unassigned" key={role.code} onClick={() => setPage("bots")}><span className={`orchestration-avatar tone-${index % 5}`}>{role.name.charAt(0)}</span><span><strong>{role.name}</strong><small>{role.department || t("orchestration.dashboard.unassigned")}</small></span></button>)}
          </div>
          {!data.roles.length ? <HomeCard title={t("orchestration.dashboard.team")}><p className="orchestration-home-empty">{t("orchestration.dashboard.noBotsHint")}</p></HomeCard> : null}
        </section> : null}

        {!loading && !error && tab === "workbench" ? <>
          <section className="orchestration-home-pulse"><span><i />{t("orchestration.dashboard.enabledSummary", { active: activeRoles.length, total: data.roles.length })}<b>·</b>{t("orchestration.dashboard.awaitingYouCount", { count: pendingApprovals.length })}</span><Button variant="ghost" onClick={() => setTab("overview")}>{t("orchestration.dashboard.flowChart")}<IconChevronRight size={12} aria-hidden /></Button></section>

          {modules.composer ? <form className="orchestration-home-composer" onSubmit={(event) => void submit(event)}>
            <textarea rows={2} value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={t("orchestration.dashboard.promptPlaceholder")} aria-label={t("orchestration.dashboard.promptPlaceholder")} disabled={busy} />
            <div className="orchestration-home-composer-bar"><div><button type="button" className="orchestration-home-icon-button" onClick={() => setPage("apps")} title={t("orchestration.dashboard.moreCapabilities")}><IconPlus size={17} aria-hidden /></button><span className="orchestration-home-model">{modelId || t("orchestration.dashboard.defaultModel")}</span><button type="button" onClick={() => setPage("tasks")}><IconTarget size={14} aria-hidden />{t("orchestration.nav.tasks")}</button><button type="button" onClick={() => setPage("knowledge")}><IconDatabase size={14} aria-hidden />{t("knowledge.title")}</button></div><button type="submit" className="orchestration-home-send" disabled={busy || !prompt.trim()} aria-label={t("orchestration.dashboard.start")}><IconArrowUp size={17} aria-hidden /></button></div>
            <p>{t("orchestration.dashboard.commandTip")}</p>
          </form> : null}

          {modules.kpis ? <section className="orchestration-home-kpis" aria-label={t("orchestration.dashboard.overview")}>{kpis.map((item) => <button type="button" key={item.id} onClick={() => setPage(item.target)} className={`orchestration-home-kpi is-${item.tone}`}><span className="orchestration-home-kpi-icon"><item.icon size={18} aria-hidden /></span><span><small>{item.label}</small><strong>{item.value}</strong><em>{item.hint}</em></span><IconChevronRight size={13} aria-hidden /></button>)}</section> : null}

          {modules.live ? <HomeCard title={t("orchestration.dashboard.live")} className="orchestration-home-live" collapsible collapsed={liveCollapsed} onToggle={() => setLiveCollapsed((value) => !value)} action={<div className="orchestration-home-live-actions"><span>{runningTasks.length ? t("orchestration.dashboard.liveCount", { count: runningTasks.length }) : t("orchestration.dashboard.idle")}</span><button type="button" onClick={(event) => { event.stopPropagation(); void refresh(); }} aria-label={t("orchestration.refresh")}><IconRefresh size={13} /></button></div>}>
            {runningTasks.length ? <div className="orchestration-home-list">{runningTasks.slice(0, 6).map((task) => <button type="button" key={task.id} onClick={() => setPage("tasks")}><span className="orchestration-home-list-icon"><IconPlay size={15} /></span><span><strong>{task.title}</strong><small>{task.roleCode || task.source}</small></span><OrchestrationStatus status={task.status} /><time>{formatOrchestrationTime(task.updatedAt, i18n.language)}</time></button>)}</div> : <p className="orchestration-home-empty">{t("orchestration.dashboard.noLive")}</p>}
          </HomeCard> : null}

          {modules.analytics ? <section className="orchestration-home-analysis">
            <HomeCard title={t("orchestration.dashboard.todos")} action={<button type="button" className="orchestration-home-link" onClick={() => openCreate("tasks")}>{t("orchestration.dashboard.addTodo")}</button>}>
              <div className="orchestration-home-todo-tabs"><button type="button" className={todoTab === "action" ? "active" : ""} onClick={() => setTodoTab("action")}>{t("orchestration.dashboard.needsAction")} ({pendingApprovals.length})</button><button type="button" className={todoTab === "mine" ? "active" : ""} onClick={() => setTodoTab("mine")}>{t("orchestration.dashboard.myTodos")} ({pendingTasks.length})</button></div>
              {todoTab === "action" ? <div className="orchestration-home-list compact">{pendingApprovals.slice(0, 5).map((approval) => <button type="button" key={approval.id} onClick={() => setPage("tasks")}><span><strong>{data.tasks.find((task) => task.id === approval.taskId)?.title ?? approval.taskId}</strong><small>{approval.channel}</small></span><OrchestrationStatus status="pending_approval" /></button>)}{!pendingApprovals.length ? <p className="orchestration-home-empty">{t("orchestration.dashboard.noAction")}</p> : null}</div> : <div className="orchestration-home-list compact">{pendingTasks.slice(0, 5).map((task) => <button type="button" key={task.id} onClick={() => setPage("tasks")}><span><strong>{task.title}</strong><small>{task.roleCode || task.source}</small></span><OrchestrationStatus status={task.status} /></button>)}{!pendingTasks.length ? <p className="orchestration-home-empty">{t("orchestration.dashboard.noTodos")}</p> : null}</div>}
            </HomeCard>
            <HomeCard title={t("orchestration.dashboard.trend")} action={<button type="button" className="orchestration-home-chip" onClick={() => setPage("tasks")}>{t("orchestration.dashboard.last7Days")}</button>}><TrendChart points={trend} /></HomeCard>
            <HomeCard title={t("orchestration.dashboard.sourceDistribution")} action={<button type="button" className="orchestration-home-chip" onClick={() => setPage("tasks")}>{t("orchestration.dashboard.last7Days")}</button>}><SourceChart tasks={data.tasks} /></HomeCard>
          </section> : null}

          {modules.bottom ? <section className="orchestration-home-bottom">
            <HomeCard title={t("orchestration.dashboard.recentRuns")} action={<button type="button" className="orchestration-home-link" onClick={() => setPage("workflows")}>{t("orchestration.viewAll")}</button>}><div className="orchestration-home-list compact">{recentRuns.map((run) => <button type="button" key={run.id} onClick={() => setPage(run.kind === "workflow" ? "workflows" : "automation")}><span className="orchestration-home-list-icon"><IconWorkflow size={15} /></span><span><strong>{run.title}</strong><small>{run.kind}</small></span><OrchestrationStatus status={run.status} /><time>{formatOrchestrationTime(run.createdAt, i18n.language)}</time></button>)}{!recentRuns.length ? <p className="orchestration-home-empty">{t("orchestration.dashboard.noRuns")}</p> : null}</div></HomeCard>
            <HomeCard title={t("orchestration.dashboard.quickActions")}><div className="orchestration-home-quick-grid">{[
              { label: t("orchestration.dashboard.createBot"), icon: IconBot, action: () => openCreate("bots") },
              { label: t("orchestration.dashboard.createAutomation"), icon: IconClock, action: () => openCreate("automation") },
              { label: t("orchestration.dashboard.createWorkflow"), icon: IconWorkflow, action: () => openCreate("workflows") },
              { label: t("orchestration.dashboard.addTask"), icon: IconListChecks, action: () => openCreate("tasks") },
              { label: t("orchestration.dashboard.connectKnowledge"), icon: IconDatabase, action: () => setPage("knowledge") },
              { label: t("orchestration.dashboard.configureModel"), icon: IconSettings, action: () => { setSettingsTab("ai"); setPage("settings"); } },
            ].map((item) => <button type="button" key={item.label} onClick={item.action}><span><item.icon size={19} /></span>{item.label}</button>)}</div></HomeCard>
            <HomeCard title={t("orchestration.dashboard.myWorkflows")} action={<button type="button" className="orchestration-home-link" onClick={() => setPage("workflows")}>{t("orchestration.viewAll")}</button>}><div className="orchestration-home-list compact">{data.workflows.slice(0, 5).map((workflow) => <button type="button" key={workflow.id} onClick={() => setPage("workflows")}><span className="orchestration-home-list-icon"><IconZap size={15} /></span><span><strong>{workflow.name}</strong><small>{workflow.triggerType}</small></span><OrchestrationStatus status={workflow.status} /></button>)}{!data.workflows.length ? <p className="orchestration-home-empty">{t("orchestration.dashboard.noWorkflows")}</p> : null}</div></HomeCard>
          </section> : null}
        </> : null}
      </div>
    </div>
  );
}
