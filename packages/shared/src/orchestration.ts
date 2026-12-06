export type OrchestrationJson =
  | null
  | boolean
  | number
  | string
  | OrchestrationJson[]
  | { [key: string]: OrchestrationJson };

export type OrchestrationRole = {
  code: string;
  name: string;
  positionCode: string;
  department: string;
  status: string;
  modelName: string;
  autonomyLevel: string;
  reportsTo: string;
  configJson: OrchestrationJson;
  lastHeartbeatAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type OrchestrationDepartment = {
  id: string;
  name: string;
  sortOrder: number;
  headCode: string;
  avatar: string;
  createdAt: string;
  updatedAt: string;
};

export type OrchestrationTask = {
  id: string;
  roleCode: string;
  title: string;
  description: string;
  source: string;
  status: string;
  riskLevel: string;
  assignedTo: string;
  createdAt: string;
  updatedAt: string;
};

export type OrchestrationApproval = {
  id: string;
  taskId: string;
  roleCode: string;
  channel: string;
  status: string;
  decidedBy: string;
  decidedAt: string | null;
  comment: string;
  rejectionReason: string;
  expiresAt: string | null;
  escalationLevel: number;
  escalationPath: OrchestrationJson;
  createdAt: string;
  updatedAt: string;
};

export type OrchestrationWorkflow = {
  id: string;
  name: string;
  description: string;
  triggerType: string;
  status: string;
  nodesJson: OrchestrationJson;
  configJson: OrchestrationJson;
  createdAt: string;
  updatedAt: string;
};

export type OrchestrationRun = {
  id: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  resultJson: OrchestrationJson;
  errorMessage: string;
  createdAt: string;
};

export type OrchestrationWorkflowRun = OrchestrationRun & {
  workflowId: string;
  triggerSource: string;
};

export type OrchestrationAutomation = {
  id: string;
  name: string;
  description: string;
  triggerExpr: string;
  actionJson: OrchestrationJson;
  status: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type OrchestrationAutomationRun = OrchestrationRun & {
  automationId: string;
};

export type OrchestrationChannel = {
  id: string;
  type: string;
  name: string;
  appId: string;
  credentialRef: string;
  defaultChatId: string;
  roleRosterJson: OrchestrationJson;
  status: string;
  enabled: boolean;
  configJson: OrchestrationJson;
  createdAt: string;
  updatedAt: string;
};

export type OrchestrationChannelRun = OrchestrationRun & {
  channelId: string;
  direction: string;
  roleCode: string;
  sessionId: string;
};

export type OrchestrationTaskInput = {
  title: string;
  description?: string;
  roleCode?: string;
  source?: string;
  status?: string;
  riskLevel?: string;
  assignedTo?: string;
};

export type OrchestrationRoleInput = {
  code: string;
  name: string;
  positionCode?: string;
  department?: string;
  status?: string;
  modelName?: string;
  autonomyLevel?: string;
  reportsTo?: string;
  configJson?: OrchestrationJson;
};

export type OrchestrationWorkflowInput = {
  name: string;
  description?: string;
  triggerType?: string;
  status?: string;
  nodesJson?: OrchestrationJson;
  configJson?: OrchestrationJson;
};

export type OrchestrationAutomationInput = {
  name: string;
  description?: string;
  triggerExpr?: string;
  actionJson?: OrchestrationJson;
  status?: string;
  enabled?: boolean;
};

export type OrchestrationMethod =
  | "orchestration.listRoles"
  | "orchestration.createRole"
  | "orchestration.updateRole"
  | "orchestration.deleteRole"
  | "orchestration.listDepartments"
  | "orchestration.listTasks"
  | "orchestration.createTask"
  | "orchestration.updateTask"
  | "orchestration.deleteTask"
  | "orchestration.getTaskSession"
  | "orchestration.bindTaskSession"
  | "orchestration.listApprovals"
  | "orchestration.decideApproval"
  | "orchestration.listWorkflows"
  | "orchestration.createWorkflow"
  | "orchestration.updateWorkflow"
  | "orchestration.deleteWorkflow"
  | "orchestration.listWorkflowRuns"
  | "orchestration.triggerWorkflow"
  | "orchestration.finishWorkflowRun"
  | "orchestration.listAutomations"
  | "orchestration.createAutomation"
  | "orchestration.updateAutomation"
  | "orchestration.deleteAutomation"
  | "orchestration.listAutomationRuns"
  | "orchestration.triggerAutomation"
  | "orchestration.listChannels"
  | "orchestration.listChannelRuns";

export type OrchestrationRequest = {
  method: OrchestrationMethod;
  params?: Record<string, unknown>;
};
