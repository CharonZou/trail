import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  IconArrowUp,
  IconBot,
  IconClock,
  IconDatabase,
  IconListChecks,
  IconPlug,
  IconWorkflow,
  IconZap,
} from "../../components/icons";
import { useAppStore } from "../../stores/app-store";
import { automationSuccessRate } from "./dashboard-model";
import { fromTrailStatus, toUnifiedTaskStatus } from "./task-status";
import { useOrchestrationWorkspace } from "./useOrchestrationWorkspace";
import "./command-board.css";

/**
 * Orchestration command board: a six-module surround console around a central
 * AI console. Layout, module vocabulary and demo script follow the EvoFlow
 * scene reference; the data layer, navigation and submission path are Trail-owned.
 */

type DockTarget =
  | "orchestration"
  | "tasks"
  | "workflows"
  | "bots"
  | "knowledge"
  | "automation"
  | "apps";

type ScriptLine = { who: "u" | "a"; text: string; dur: number };

const SCRIPT: ScriptLine[] = [
  { who: "u", text: "把昨天的周报整理成简报，发给项目群，再设个周五提醒", dur: 4.4 },
  { who: "a", text: "收到 · 已拆解为 3 步，开始派发 →", dur: 2.8 },
  { who: "a", text: "① 从知识库调取《周报-1028》", dur: 3.0 },
  { who: "a", text: "② 简报生成完毕（智能体·写手 交付）", dur: 3.2 },
  { who: "a", text: "③ 已发送至项目群 · 周五提醒已创建", dur: 3.4 },
  { who: "a", text: "✓ 全部完成，用时 26 秒", dur: 3.4 },
];

const FLOW_NODES = ["触发", "解析", "生成", "校验", "交付"];

const PLACEHOLDERS = [
  "输入需求，回车发送…",
  "试试：帮我整理周报…",
  "试试：每天早上推送简报…",
];

const MOCK_AGENTS = [
  { name: "写手 Writer", status: "撰写简报中", active: true, tone: "purple" },
  { name: "分析师 Analyst", status: "空闲 · 待命", active: false, tone: "cyan" },
  { name: "助理 Assistant", status: "等待派单", active: false, tone: "amber" },
];

const MOCK_KNOWLEDGE = [
  { name: "周报-1028.md", match: 96, hit: true },
  { name: "周报-1021.md", match: 88, hit: true },
  { name: "产品FAQ.md", match: 42, hit: false },
  { name: "会议纪要-1015.md", match: 31, hit: false },
];

const MOCK_AUTOMATIONS = [
  { trigger: "每天 09:00", action: "晨间简报 → 推送项目群" },
  { trigger: "每周五 17:00", action: "周报归档 → 知识库" },
  { trigger: "每天 18:30", action: "未办事项提醒 → 企业微信" },
];

const MOCK_APPS = [
  { name: "我的工作台", meta: "自定义 · 运行中", on: true },
  { name: "翻译助手", meta: "AI 应用 · 运行中", on: true },
  { name: "报告生成器", meta: "Agent 应用", on: true },
  { name: "＋ 接入应用", meta: "开放接口", on: false },
];

type BoardTask = { title: string; state: "pending" | "running" | "done"; pct: number | null };

function useScriptPlayer() {
  const [lineIdx, setLineIdx] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setElapsed((value) => value + 0.2), 200);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const line = SCRIPT[lineIdx];
    if (line && elapsed >= line.dur) {
      setElapsed(0);
      setLineIdx((index) => (index + 1) % SCRIPT.length);
    }
  }, [elapsed, lineIdx]);

  const current = SCRIPT[lineIdx];
  const visible: ScriptLine[] = [];
  for (let i = 0; i <= lineIdx && i < SCRIPT.length; i += 1) visible.push(SCRIPT[i]);
  const typedChars = current
    ? Math.min(current.text.length, Math.floor(elapsed / 0.05))
    : 0;

  return { visible, lineIdx, current, typedChars };
}

function PanelShell({
  title,
  en,
  color,
  target,
  active,
  delay,
  children,
  t,
}: {
  title: string;
  en: string;
  color: string;
  target: DockTarget | null;
  active: boolean;
  delay: number;
  children: ReactNode;
  t: (key: string, opts?: { defaultValue?: string }) => string;
}) {
  const setPage = useAppStore((state) => state.setPage);
  return (
    <section
      className={`cb-panel ${active ? "is-active" : ""}`}
      style={{ "--cb-color": color, "--cb-delay": `${delay}ms` } as React.CSSProperties}
      onClick={target ? () => setPage(target) : undefined}
    >
      <header className="cb-panel-head">
        <span className="cb-panel-title">{title}</span>
        <span className="cb-panel-en">{en}</span>
        <span className="cb-panel-led" aria-hidden />
      </header>
      <div className="cb-panel-body">{children}</div>
      <span className="cb-panel-hint">{t("orchestration.board.panelHint", { defaultValue: "点击模块查看详情" })}</span>
    </section>
  );
}

export function OrchestrationCommandBoard() {
  const { t } = useTranslation();
  const { data, loading, error, refresh } = useOrchestrationWorkspace();
  const setPage = useAppStore((state) => state.setPage);
  const newSession = useAppStore((state) => state.newSession);
  const sendPrompt = useAppStore((state) => state.sendPrompt);
  const workspacePath = useAppStore((state) => state.workspace?.path ?? null);
  const showToast = useAppStore((state) => state.showToast);

  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [entered, setEntered] = useState(false);
  const [activeDock, setActiveDock] = useState<DockTarget>("orchestration");
  const { visible, lineIdx, current, typedChars } = useScriptPlayer();

  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const tasks: BoardTask[] = useMemo(() => {
    if (data.tasks.length === 0) {
      return [
        { title: "整理会议纪要", state: "pending", pct: null },
        { title: "客户FAQ整理", state: "running", pct: 0.62 },
        { title: "周报汇总", state: "pending", pct: null },
        { title: "✓ 发送项目简报", state: "done", pct: 1 },
        { title: "✓ 数据日报", state: "done", pct: 1 },
      ];
    }
    return data.tasks.slice(0, 6).map((task) => {
      const status = toUnifiedTaskStatus(fromTrailStatus(task.status));
      if (status === "completed") return { title: task.title, state: "done" as const, pct: 1 };
      if (status === "running") return { title: task.title, state: "running" as const, pct: 0.62 };
      return { title: task.title, state: "pending" as const, pct: null };
    });
  }, [data.tasks]);

  const pendingCount = tasks.filter((item) => item.state === "pending").length;
  const runningCount = tasks.filter((item) => item.state === "running").length;
  const doneCount = tasks.filter((item) => item.state === "done").length;

  const agents = useMemo(() => {
    if (data.roles.length === 0) return MOCK_AGENTS;
    return data.roles.slice(0, 3).map((role, index) => ({
      name: role.name,
      status: role.status === "active" ? t("orchestration.board.agentWorking", { defaultValue: "撰写简报中" }) : t("orchestration.board.agentIdle", { defaultValue: "空闲 · 待命" }),
      active: role.status === "active",
      tone: ["purple", "cyan", "amber"][index % 3],
    }));
  }, [data.roles, t]);

  const automations = useMemo(() => {
    if (data.automations.length === 0) return MOCK_AUTOMATIONS;
    return data.automations.slice(0, 3).map((item) => ({
      trigger: item.triggerExpr || item.name,
      action: item.description || item.name,
    }));
  }, [data.automations]);

  const workflowRuns = data.workflowRuns.length;
  const successRate = automationSuccessRate(data.automationRuns);
  const runCount = workflowRuns > 0 ? workflowRuns : 1241;
  const rateText = successRate === null ? "99.2%" : `${successRate}%`;

  const placeholders = PLACEHOLDERS;
  const placeholder = placeholders[Math.floor(Date.now() / 4000) % placeholders.length];

  const go = (target: DockTarget) => {
    setActiveDock(target);
    if (target !== "orchestration") setPage(target);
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
      showToast(cause instanceof Error ? cause.message : String(cause), { variant: "error" });
    } finally {
      setBusy(false);
    }
  };

  const dock: { id: DockTarget; label: string; en: string; icon: typeof IconBot }[] = [
    { id: "orchestration", label: t("orchestration.board.console", { defaultValue: "对话指挥台" }), en: "AI CONSOLE", icon: IconZap },
    { id: "tasks", label: t("orchestration.nav.tasks", { defaultValue: "任务中心" }), en: "TASK CENTER", icon: IconListChecks },
    { id: "workflows", label: t("orchestration.nav.workflows", { defaultValue: "工作流" }), en: "WORKFLOW", icon: IconWorkflow },
    { id: "bots", label: t("orchestration.board.agents", { defaultValue: "智能体员工" }), en: "AI AGENTS", icon: IconBot },
    { id: "knowledge", label: t("knowledge.title", { defaultValue: "知识库" }), en: "KNOWLEDGE", icon: IconDatabase },
    { id: "automation", label: t("orchestration.nav.automation", { defaultValue: "自动化" }), en: "AUTOMATION", icon: IconClock },
    { id: "apps", label: t("orchestration.board.plugins", { defaultValue: "扩展应用" }), en: "PLUGINS", icon: IconPlug },
  ];

  return (
    <div className={`cb-board ${entered ? "is-entered" : ""}`}>
      <div className="cb-bg" aria-hidden />

      <header className="cb-topbar">
        <div className="cb-brand">
          <span className="cb-brand-mark" aria-hidden />
          <span className="cb-brand-name">Trail · {t("workbench.orchestrationTitle", { defaultValue: "智能体编排" })}</span>
          <span className="cb-brand-badge">{t("orchestration.board.liveBadge", { defaultValue: "平台实况" })}</span>
        </div>
        <div className="cb-topbar-hint">
          {t("orchestration.board.tourHint", { defaultValue: "自动巡游讲解，点击模块查看详情…" })}
        </div>
      </header>

      {error ? (
        <div className="cb-error">
          <span>{error}</span>
          <button type="button" onClick={() => void refresh()}>{t("orchestration.retry", { defaultValue: "重试" })}</button>
        </div>
      ) : null}

      <div className="cb-stage">
        {/* 左列 */}
        <div className="cb-col cb-col-left">
          <PanelShell title={t("orchestration.nav.tasks", { defaultValue: "任务中心" })} en="TASK CENTER" color="#e5a72f" target="tasks" active={activeDock === "tasks"} delay={120} t={t}>
            <div className="cb-task-cols">
              <span>{t("orchestration.status.inbox", { defaultValue: "待办" })} · {pendingCount}</span>
              <span>{t("orchestration.status.running", { defaultValue: "进行中" })} · {runningCount}</span>
              <span>{t("orchestration.status.completed", { defaultValue: "已完成" })} · {doneCount}</span>
            </div>
            <ul className="cb-task-list">
              {tasks.map((task, index) => (
                <li key={`${task.title}-${index}`} className={`cb-task is-${task.state}`}>
                  <span className="cb-task-title">{task.title}</span>
                  {task.pct != null ? (
                    <span className="cb-task-bar"><i style={{ width: `${Math.round(task.pct * 100)}%` }} /></span>
                  ) : null}
                </li>
              ))}
            </ul>
          </PanelShell>

          <PanelShell title={t("orchestration.nav.workflows", { defaultValue: "工作流" })} en="WORKFLOW" color="#b06be8" target="workflows" active={activeDock === "workflows"} delay={220} t={t}>
            <p className="cb-flow-trigger">{t("orchestration.board.flowTrigger", { defaultValue: "手动 / 定时 / Webhook 触发" })}</p>
            <div className="cb-flow-nodes">
              {FLOW_NODES.map((node, index) => (
                <span key={node} className="cb-flow-node" style={{ "--node-index": index } as React.CSSProperties}>
                  <i aria-hidden />
                  <em>{node}</em>
                </span>
              ))}
            </div>
            <p className="cb-flow-note">{t("orchestration.board.flowNodeNote", { defaultValue: "节点 = 一步操作：调用 AI · 查询 · 发送 · 审批" })}</p>
            <p className="cb-flow-rate">{t("orchestration.board.flowRate", { defaultValue: "运行 {{count}} 次 · 成功率 {{rate}}", count: runCount, rate: rateText })}</p>
          </PanelShell>

          <PanelShell title={t("orchestration.nav.automation", { defaultValue: "自动化" })} en="AUTOMATION" color="#8fd66b" target="automation" active={activeDock === "automation"} delay={320} t={t}>
            <ul className="cb-auto-list">
              {automations.map((item, index) => (
                <li key={`${item.trigger}-${index}`} className="cb-auto-item">
                  <strong>{item.trigger}</strong>
                  <span>{item.action}</span>
                  <i className="cb-auto-led" aria-hidden />
                </li>
              ))}
            </ul>
            <p className="cb-auto-countdown">{t("orchestration.board.nextFire", { defaultValue: "距下次触发" })} <b>09:31:12</b></p>
          </PanelShell>
        </div>

        {/* 中央指挥台 */}
        <section
          className={`cb-core ${activeDock === "orchestration" ? "is-active" : ""}`}
          style={{ "--cb-delay": "60ms" } as React.CSSProperties}
          onClick={() => go("orchestration")}
        >
          <header className="cb-panel-head cb-core-head">
            <span className="cb-panel-title">{t("orchestration.board.console", { defaultValue: "对话指挥台" })}</span>
            <span className="cb-panel-en">AI CONSOLE</span>
            <span className="cb-panel-led" aria-hidden />
          </header>
          <p className="cb-core-subtitle">{t("orchestration.board.coreSubtitle", { defaultValue: "超级助手 · 小W —— 把需求变成已完成的事" })}</p>

          <div className="cb-core-chat">
            {visible.map((line, index) => {
              const isCurrent = index === visible.length - 1;
              const text = isCurrent && current ? line.text.slice(0, typedChars) : line.text;
              const isUser = line.who === "u";
              return (
                <div key={`${index}-${line.text}`} className={`cb-bubble ${isUser ? "is-user" : "is-agent"}`}>
                  <span>{text}</span>
                  {isCurrent && !isUser && typedChars < line.text.length ? <i className="cb-caret" aria-hidden /> : null}
                </div>
              );
            })}
          </div>

          <ol className="cb-core-steps">
            {[
              { label: t("orchestration.board.stepSource", { defaultValue: "① 调取资料" }), target: t("orchestration.board.stepKnowledge", { defaultValue: "知识库" }), done: lineIdx > 2, run: lineIdx === 2 },
              { label: t("orchestration.board.stepWrite", { defaultValue: "② 生成简报" }), target: t("orchestration.board.stepAgent", { defaultValue: "智能体 · 写手" }), done: lineIdx > 3, run: lineIdx === 3 },
              { label: t("orchestration.board.stepSend", { defaultValue: "③ 发送 / 提醒" }), target: t("orchestration.board.stepAuto", { defaultValue: "自动化" }), done: lineIdx > 4, run: lineIdx === 4 },
            ].map((step) => (
              <li key={step.label} className={`cb-step ${step.done ? "is-done" : step.run ? "is-run" : ""}`}>
                <i aria-hidden />
                <span className="cb-step-label">{step.label}{step.done ? "  ✓" : step.run ? " ▌" : ""}</span>
                <span className="cb-step-target">→ {step.target}</span>
              </li>
            ))}
          </ol>

          <form className="cb-core-input" onSubmit={(event) => void submit(event)}>
            <input
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder={prompt || placeholder}
              aria-label={t("orchestration.board.console", { defaultValue: "对话指挥台" })}
              disabled={busy}
            />
            <button type="submit" disabled={busy || !prompt.trim()} aria-label={t("orchestration.dashboard.start", { defaultValue: "开始" })}>
              <IconArrowUp size={15} aria-hidden />
            </button>
          </form>
        </section>

        {/* 右列 */}
        <div className="cb-col cb-col-right">
          <PanelShell title={t("orchestration.board.agents", { defaultValue: "智能体员工" })} en="AI AGENTS" color="#8264c8" target="bots" active={activeDock === "bots"} delay={120} t={t}>
            <div className="cb-agent-grid">
              {agents.map((agent) => (
                <div key={agent.name} className={`cb-agent is-${agent.tone} ${agent.active ? "is-active" : ""}`}>
                  <span className="cb-agent-avatar" aria-hidden>{agent.name.charAt(0)}</span>
                  <span className="cb-agent-name">{agent.name}</span>
                  <span className="cb-agent-status">{agent.status}</span>
                  <span className="cb-agent-bar"><i style={{ width: agent.active ? "62%" : "18%" }} /></span>
                </div>
              ))}
            </div>
            <p className="cb-agent-foot">{t("orchestration.board.agentFoot", { defaultValue: "在岗 {{active}} 人 · 本周完成任务 {{done}} 项", active: agents.length, done: 27 })}</p>
          </PanelShell>

          <PanelShell title={t("knowledge.title", { defaultValue: "知识库" })} en="KNOWLEDGE" color="#6fc6d8" target="knowledge" active={activeDock === "knowledge"} delay={220} t={t}>
            <div className="cb-know-search" role="search">
              <span>{t("orchestration.board.search", { defaultValue: "搜索: 周报" })}<i className="cb-caret" aria-hidden /></span>
            </div>
            <ul className="cb-know-list">
              {MOCK_KNOWLEDGE.map((file) => (
                <li key={file.name} className={`cb-know-item ${file.hit ? "is-hit" : ""}`}>
                  <span>{file.name}</span>
                  <em>{file.match}%</em>
                </li>
              ))}
            </ul>
            <p className="cb-know-foot">{t("orchestration.board.knowFoot", { defaultValue: "共 128 份文档 · 向量检索 0.2s" })}</p>
          </PanelShell>

          <PanelShell title={t("orchestration.board.plugins", { defaultValue: "扩展应用" })} en="PLUGINS" color="#4f8dff" target="apps" active={activeDock === "apps"} delay={320} t={t}>
            <div className="cb-app-grid">
              {MOCK_APPS.map((app) => (
                <div key={app.name} className={`cb-app ${app.on ? "is-on" : "is-off"}`}>
                  <span className="cb-app-glyph" aria-hidden>{app.name.charAt(0)}</span>
                  <span className="cb-app-meta">
                    <strong>{app.name}</strong>
                    <em>{app.on ? `● ${app.meta}` : `◌ ${app.meta}`}</em>
                  </span>
                </div>
              ))}
            </div>
            <p className="cb-app-foot">{t("orchestration.board.appFoot", { defaultValue: "自定义工作台 · 自定义 Agent / AI 应用，即插即用" })}</p>
          </PanelShell>
        </div>
      </div>

      <nav className="cb-dock" aria-label={t("orchestration.board.dock", { defaultValue: "模块导航" })}>
        {dock.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`cb-dock-item ${activeDock === item.id ? "is-active" : ""}`}
            onClick={() => go(item.id)}
          >
            <item.icon size={15} aria-hidden />
            <span>{item.label}</span>
            <small>{item.en}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}
