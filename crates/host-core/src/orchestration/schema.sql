-- Orchestration domain: roles (positions/employees), departments, tasks and
-- approval gates (schema v30). host-core owns these tables; the workbench
-- plugin reads them through the host RPC surface.
--
-- Cross-entity references are weak (no CASCADE FK) for this first slice: a
-- role/department is reaped explicitly by the owning service, so task and
-- approval rows are not silently cascaded away before their history can be
-- reviewed.

CREATE TABLE IF NOT EXISTS orchestration_roles (
  code              TEXT PRIMARY KEY NOT NULL,
  name              TEXT NOT NULL,
  position_code     TEXT NOT NULL DEFAULT '',
  department        TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'paused', 'draft')),
  model_name        TEXT NOT NULL DEFAULT '',
  autonomy_level    TEXT NOT NULL DEFAULT 'approval_for_all'
                    CHECK (autonomy_level IN ('full_auto', 'approval_for_risky', 'approval_for_all')),
  reports_to        TEXT NOT NULL DEFAULT '',
  config_json       TEXT NOT NULL DEFAULT '{}',
  last_heartbeat_at INTEGER,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_roles_department
  ON orchestration_roles(department, name);

CREATE TABLE IF NOT EXISTS orchestration_departments (
  id         TEXT PRIMARY KEY NOT NULL,
  name       TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  head_code  TEXT NOT NULL DEFAULT '',
  avatar     TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orchestration_tasks (
  id          TEXT PRIMARY KEY NOT NULL,
  role_code   TEXT NOT NULL DEFAULT '',
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT 'console'
              CHECK (source IN ('console', 'workflow', 'automation')),
  status      TEXT NOT NULL DEFAULT 'proposed'
              CHECK (status IN ('proposed', 'pending_approval', 'approved', 'rejected',
                                'executing', 'completed', 'failed')),
  risk_level  TEXT NOT NULL DEFAULT 'low'
              CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  assigned_to TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_tasks_role
  ON orchestration_tasks(role_code, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_orchestration_tasks_status
  ON orchestration_tasks(status, created_at DESC);

CREATE TABLE IF NOT EXISTS orchestration_approvals (
  id               TEXT PRIMARY KEY NOT NULL,
  task_id          TEXT NOT NULL DEFAULT '',
  role_code        TEXT NOT NULL DEFAULT '',
  channel          TEXT NOT NULL DEFAULT 'desktop',
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'approved', 'rejected', 'timeout', 'escalated')),
  decided_by       TEXT NOT NULL DEFAULT '',
  decided_at       INTEGER,
  comment          TEXT NOT NULL DEFAULT '',
  rejection_reason TEXT NOT NULL DEFAULT '',
  expires_at       INTEGER,
  escalation_level INTEGER NOT NULL DEFAULT 0,
  escalation_path  TEXT NOT NULL DEFAULT '[]',
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_approvals_role
  ON orchestration_approvals(role_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orchestration_approvals_status
  ON orchestration_approvals(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orchestration_approvals_task
  ON orchestration_approvals(task_id);

-- Workflow definitions and their run history. The definition stores the node
-- graph and trigger configuration; each run records status, timing and a
-- result/error payload. Execution itself is driven by agent-runtime, not here.
CREATE TABLE IF NOT EXISTS orchestration_workflows (
  id           TEXT PRIMARY KEY NOT NULL,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  trigger_type TEXT NOT NULL DEFAULT 'manual'
               CHECK (trigger_type IN ('manual', 'schedule', 'webhook')),
  status       TEXT NOT NULL DEFAULT 'active'
               CHECK (status IN ('active', 'paused', 'draft')),
  nodes_json   TEXT NOT NULL DEFAULT '[]',
  config_json  TEXT NOT NULL DEFAULT '{}',
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_workflows_status
  ON orchestration_workflows(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS orchestration_workflow_runs (
  id             TEXT PRIMARY KEY NOT NULL,
  workflow_id    TEXT NOT NULL DEFAULT '',
  trigger_source TEXT NOT NULL DEFAULT 'manual'
                 CHECK (trigger_source IN ('manual', 'schedule', 'webhook')),
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  started_at     INTEGER,
  finished_at    INTEGER,
  result_json    TEXT NOT NULL DEFAULT '{}',
  error_message  TEXT NOT NULL DEFAULT '',
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_workflow_runs_workflow
  ON orchestration_workflow_runs(workflow_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orchestration_workflow_runs_status
  ON orchestration_workflow_runs(status, created_at DESC);

-- Automation rules and their run history. A rule binds a trigger expression
-- to an action payload; runs record status, timing and a result/error payload.
-- Scheduling and action delivery are driven by host services, not by this table.
CREATE TABLE IF NOT EXISTS orchestration_automations (
  id           TEXT PRIMARY KEY NOT NULL,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  trigger_expr TEXT NOT NULL DEFAULT '',
  action_json  TEXT NOT NULL DEFAULT '{}',
  status       TEXT NOT NULL DEFAULT 'active'
               CHECK (status IN ('active', 'paused', 'draft')),
  enabled      INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_automations_status
  ON orchestration_automations(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS orchestration_automation_runs (
  id             TEXT PRIMARY KEY NOT NULL,
  automation_id  TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  started_at     INTEGER,
  finished_at    INTEGER,
  result_json    TEXT NOT NULL DEFAULT '{}',
  error_message  TEXT NOT NULL DEFAULT '',
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_automation_runs_automation
  ON orchestration_automation_runs(automation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orchestration_automation_runs_status
  ON orchestration_automation_runs(status, created_at DESC);

-- Session ownership linkage for orchestration sessions. A weak one-row-per-
-- session link records the owning role, conversation kind and bound task; the
-- session transcript itself stays in the core sessions table. No CASCADE FK:
-- deleting the session reaps its link explicitly.
CREATE TABLE IF NOT EXISTS orchestration_session_links (
  session_id TEXT PRIMARY KEY NOT NULL,
  role_code  TEXT NOT NULL DEFAULT '',
  kind       TEXT NOT NULL DEFAULT 'chat'
             CHECK (kind IN ('legacy', 'duty', 'task', 'chat')),
  task_id    TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_session_links_role
  ON orchestration_session_links(role_code, kind);
CREATE INDEX IF NOT EXISTS idx_orchestration_session_links_task
  ON orchestration_session_links(task_id);

-- IM / messaging channel definitions and their delivery run history. A channel
-- references the host credential store by `credential_ref`; no app secret or
-- token is stored as plaintext here. The role roster maps owning roles to
-- channel-specific bot/chat targets. Actual provider delivery is driven by a
-- host service, not by this table.
CREATE TABLE IF NOT EXISTS orchestration_channels (
  id               TEXT PRIMARY KEY NOT NULL,
  type             TEXT NOT NULL DEFAULT 'webhook'
                   CHECK (type IN ('feishu', 'dingtalk', 'wechat', 'webhook', 'desktop')),
  name             TEXT NOT NULL,
  app_id           TEXT NOT NULL DEFAULT '',
  credential_ref   TEXT NOT NULL DEFAULT '',
  default_chat_id  TEXT NOT NULL DEFAULT '',
  role_roster_json TEXT NOT NULL DEFAULT '[]',
  status           TEXT NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'paused', 'draft')),
  enabled          INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  config_json      TEXT NOT NULL DEFAULT '{}',
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_channels_status
  ON orchestration_channels(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS orchestration_channel_runs (
  id             TEXT PRIMARY KEY NOT NULL,
  channel_id     TEXT NOT NULL DEFAULT '',
  direction      TEXT NOT NULL DEFAULT 'outbound'
                 CHECK (direction IN ('inbound', 'outbound')),
  role_code      TEXT NOT NULL DEFAULT '',
  session_id     TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  started_at     INTEGER,
  finished_at    INTEGER,
  result_json    TEXT NOT NULL DEFAULT '{}',
  error_message  TEXT NOT NULL DEFAULT '',
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orchestration_channel_runs_channel
  ON orchestration_channel_runs(channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orchestration_channel_runs_status
  ON orchestration_channel_runs(status, created_at DESC);
