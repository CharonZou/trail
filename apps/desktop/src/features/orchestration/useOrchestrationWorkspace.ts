import { useCallback, useEffect, useRef, useState } from "react";
import type {
  OrchestrationApproval,
  OrchestrationAutomation,
  OrchestrationAutomationRun,
  OrchestrationChannel,
  OrchestrationChannelRun,
  OrchestrationDepartment,
  OrchestrationRole,
  OrchestrationTask,
  OrchestrationWorkflow,
  OrchestrationWorkflowRun,
} from "@trail/shared";
import { api } from "../../lib/api";

export type OrchestrationWorkspaceData = {
  roles: OrchestrationRole[];
  departments: OrchestrationDepartment[];
  tasks: OrchestrationTask[];
  approvals: OrchestrationApproval[];
  workflows: OrchestrationWorkflow[];
  workflowRuns: OrchestrationWorkflowRun[];
  automations: OrchestrationAutomation[];
  automationRuns: OrchestrationAutomationRun[];
  channels: OrchestrationChannel[];
  channelRuns: OrchestrationChannelRun[];
};

const EMPTY_DATA: OrchestrationWorkspaceData = {
  roles: [],
  departments: [],
  tasks: [],
  approvals: [],
  workflows: [],
  workflowRuns: [],
  automations: [],
  automationRuns: [],
  channels: [],
  channelRuns: [],
};

/** Load only host-owned records; no EvoFlow service or demo data is involved. */
export function useOrchestrationWorkspace() {
  const [data, setData] = useState<OrchestrationWorkspaceData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const ticket = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const [
        roles,
        departments,
        tasks,
        approvals,
        workflows,
        workflowRuns,
        automations,
        automationRuns,
        channels,
        channelRuns,
      ] = await Promise.all([
        api.orchestrationListRoles(),
        api.orchestrationListDepartments(),
        api.orchestrationListTasks(),
        api.orchestrationListApprovals(),
        api.orchestrationListWorkflows(),
        api.orchestrationListWorkflowRuns(),
        api.orchestrationListAutomations(),
        api.orchestrationListAutomationRuns(),
        api.orchestrationListChannels(),
        api.orchestrationListChannelRuns(),
      ]);
      if (ticket !== generation.current) return;
      setData({
        roles: roles.roles,
        departments: departments.departments,
        tasks: tasks.tasks,
        approvals: approvals.approvals,
        workflows: workflows.workflows,
        workflowRuns: workflowRuns.runs,
        automations: automations.automations,
        automationRuns: automationRuns.runs,
        channels: channels.channels,
        channelRuns: channelRuns.runs,
      });
    } catch (cause) {
      if (ticket !== generation.current) return;
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (ticket === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      generation.current += 1;
    };
  }, [refresh]);

  return { data, loading, error, refresh };
}
