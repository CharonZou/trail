import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { OrchestrationDepartment, OrchestrationRole, SessionSummary } from "@trail/shared";
import {
  IconBot,
  IconChevronDown,
  IconChevronLeft,
  IconFolder,
  IconListChecks,
  IconRefresh,
  IconUser,
} from "../../components/icons";
import { cx } from "../../components/ui";
import { api } from "../../lib/api";
import { useAppStore } from "../../stores/app-store";
import { DEFAULT_WORKBENCH } from "../workbench/workbench-registry";
import {
  compactThreadDate,
  orchestrationThreadGroups,
  orchestrationThreads,
  orchestrationWorkspaces,
} from "./orchestration-sidebar-model";
import "./orchestration-sidebar.css";

/**
 * Orchestration thread sidebar.
 *
 * Visual and interaction language derives from EvoFlow's conversation list
 * (Copyright (c) 2026 景银泰 / EvovexAI, PolyForm Noncommercial 1.0.0), ported
 * to a Trail-owned React module. Every row reads live Trail state: task threads
 * are the host session list, BOT rows are the orchestration roles loaded from
 * host-core, and department rows are the orchestration departments.
 */

type SidebarTab = "tasks" | "bots" | "departments";

export function OrchestrationSidebarPanel() {
  const { t } = useTranslation();
  const sessions = useAppStore((state) => state.sessions);
  const sessionMeta = useAppStore((state) => state.sessionMeta);
  const projectMeta = useAppStore((state) => state.projectMeta);
  const activeSessionId = useAppStore((state) => state.activeSessionId);
  const selectSession = useAppStore((state) => state.selectSession);
  const setPage = useAppStore((state) => state.setPage);
  const refreshSessions = useAppStore((state) => state.refreshSessions);
  const setWorkbench = useAppStore((state) => state.setWorkbench);

  const [tab, setTab] = useState<SidebarTab>("tasks");
  const [workspace, setWorkspace] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [roles, setRoles] = useState<OrchestrationRole[]>([]);
  const [departments, setDepartments] = useState<OrchestrationDepartment[]>([]);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const ticket = useRef(0);

  const loadDirectory = useCallback(async () => {
    const current = ++ticket.current;
    setDirectoryError(null);
    try {
      const [roleResult, departmentResult] = await Promise.all([
        api.orchestrationListRoles(),
        api.orchestrationListDepartments(),
      ]);
      if (current !== ticket.current) return;
      setRoles(roleResult.roles);
      setDepartments(departmentResult.departments);
    } catch (cause) {
      if (current !== ticket.current) return;
      setDirectoryError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useEffect(() => {
    void loadDirectory();
    return () => {
      ticket.current += 1;
    };
  }, [loadDirectory]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshSessions(), loadDirectory()]);
    } catch (cause) {
      setDirectoryError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRefreshing(false);
    }
  }, [refreshSessions, loadDirectory]);

  const threads = useMemo(
    () => orchestrationThreads(sessions, sessionMeta),
    [sessions, sessionMeta],
  );
  const workspaces = useMemo(
    () => orchestrationWorkspaces(threads, projectMeta),
    [threads, projectMeta],
  );
  const groups = useMemo(
    () =>
      orchestrationThreadGroups(threads, {
        workspace,
        projectMeta,
        unassignedLabel: t("orchestration.sidebar.defaultWorkspace"),
      }),
    [threads, workspace, projectMeta, t],
  );

  const openSession = (session: SessionSummary) => {
    void selectSession(session.id).catch((error: unknown) => {
      console.warn("Failed to open orchestration thread", error);
    });
    setPage("chat");
  };

  /** Leaving the mode is an explicit control here, not a destination entry. */
  const exitOrchestration = () => {
    setWorkbench(DEFAULT_WORKBENCH);
    setPage("chat");
  };

  const tabs: { id: SidebarTab; label: string; icon: ReactNode }[] = [
    { id: "tasks", label: t("orchestration.sidebar.tabs.tasks"), icon: <IconListChecks size={13} aria-hidden /> },
    { id: "bots", label: t("orchestration.sidebar.tabs.bots"), icon: <IconBot size={13} aria-hidden /> },
    { id: "departments", label: t("orchestration.sidebar.tabs.departments"), icon: <IconUser size={13} aria-hidden /> },
  ];

  return (
    <div className="orchestration-sidebar" data-tab={tab}>
      <div className="orchestration-sidebar-header">
        <div className="orchestration-sidebar-tabs" role="tablist" aria-label={t("orchestration.sidebar.tabs.label")}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={cx("orchestration-sidebar-tab", tab === item.id && "is-active")}
              data-nav={`orchestration-sidebar-${item.id}`}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className={cx("orchestration-sidebar-refresh", refreshing && "is-spinning")}
          title={t("orchestration.refresh")}
          aria-label={t("orchestration.refresh")}
          data-action="orchestration-sidebar-refresh"
          disabled={refreshing}
          onClick={() => void refresh()}
        >
          <IconRefresh size={14} aria-hidden />
        </button>
      </div>

      {tab === "tasks" ? (
        <>
          <label className="orchestration-sidebar-workspace">
            <IconFolder size={13} aria-hidden />
            <select
              value={workspace ?? ""}
              aria-label={t("orchestration.sidebar.workspaceLabel")}
              data-action="orchestration-sidebar-workspace"
              onChange={(event) => setWorkspace(event.target.value || null)}
            >
              <option value="">{t("orchestration.sidebar.allWorkspaces")}</option>
              {workspaces.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            <IconChevronDown size={13} aria-hidden />
          </label>

          <div className="orchestration-sidebar-list" role="tabpanel">
            {groups.length === 0 ? (
              <p className="orchestration-sidebar-empty">{t("orchestration.sidebar.emptyTasks")}</p>
            ) : (
              groups.map((group) => {
                const isCollapsed = collapsed[group.key] === true;
                return (
                  <section key={group.key} className="orchestration-sidebar-group">
                    <button
                      type="button"
                      className="orchestration-sidebar-group-head"
                      aria-expanded={!isCollapsed}
                      onClick={() =>
                        setCollapsed((prev) => ({ ...prev, [group.key]: !isCollapsed }))
                      }
                    >
                      <span className="orchestration-sidebar-group-icon" aria-hidden>
                        {group.path ? <IconFolder size={13} /> : <IconChevronDown size={13} />}
                      </span>
                      <span className="orchestration-sidebar-group-label">{group.label}</span>
                      <span className="orchestration-sidebar-group-count">{group.sessions.length}</span>
                    </button>
                    {!isCollapsed
                      ? group.sessions.map((session) => (
                          <button
                            key={session.id}
                            type="button"
                            className={cx(
                              "orchestration-sidebar-thread",
                              session.id === activeSessionId && "is-active",
                            )}
                            data-sidebar-session-row={session.id}
                            title={session.title}
                            onClick={() => openSession(session)}
                          >
                            <span className="orchestration-sidebar-thread-title">{session.title}</span>
                            <span className="orchestration-sidebar-thread-date">
                              {compactThreadDate(session.updatedAt)}
                            </span>
                          </button>
                        ))
                      : null}
                  </section>
                );
              })
            )}
          </div>
        </>
      ) : null}

      {tab === "bots" ? (
        <div className="orchestration-sidebar-list" role="tabpanel">
          {directoryError ? (
            <p className="orchestration-sidebar-empty">{directoryError}</p>
          ) : roles.length === 0 ? (
            <p className="orchestration-sidebar-empty">{t("orchestration.sidebar.emptyBots")}</p>
          ) : (
            roles.map((role) => (
              <button
                key={role.code}
                type="button"
                className="orchestration-sidebar-thread is-directory"
                title={role.name}
                onClick={() => setPage("bots")}
              >
                <span className={cx("orchestration-sidebar-dot", role.status === "active" && "is-online")} aria-hidden />
                <span className="orchestration-sidebar-thread-title">{role.name}</span>
                <span className="orchestration-sidebar-thread-date">
                  {role.department || t("orchestration.bots.noDepartment")}
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}

      {tab === "departments" ? (
        <div className="orchestration-sidebar-list" role="tabpanel">
          {directoryError ? (
            <p className="orchestration-sidebar-empty">{directoryError}</p>
          ) : departments.length === 0 ? (
            <p className="orchestration-sidebar-empty">{t("orchestration.sidebar.emptyDepartments")}</p>
          ) : (
            departments.map((department) => (
              <button
                key={department.id}
                type="button"
                className="orchestration-sidebar-thread is-directory"
                title={department.name}
                onClick={() => setPage("bots")}
              >
                <span className="orchestration-sidebar-dot" aria-hidden />
                <span className="orchestration-sidebar-thread-title">{department.name}</span>
                <span className="orchestration-sidebar-thread-date">
                  {department.headCode || t("orchestration.sidebar.departmentRoot")}
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}

      <button
        type="button"
        className="orchestration-sidebar-exit"
        title={t("orchestration.sidebar.exitMode")}
        data-action="orchestration-exit"
        onClick={exitOrchestration}
      >
        <IconChevronLeft size={14} aria-hidden />
        <span>{t("orchestration.sidebar.exitMode")}</span>
      </button>
    </div>
  );
}
