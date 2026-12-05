# EvoFlow 代码深度解读

> 阅读对象：想真正理解 EvoFlow 内部机理的人（而不是只想抄界面的人）。
> 依据：`D:\Myproject\EvoFlow-main` 实际源码、`backend/ARCHITECTURE.md`、`docs/contribute/repo-map.md`、`AGENTS.md`、`config.yaml`、`persistence/schema.py` 等一手文件。
> 统计均为本机实测。

---

## 0. 一句话结论

EvoFlow 不是"一个聊天框 + 几个工具"，而是**一套以 LangGraph 为执行内核的多人格 Agent 运行时 + 企业组织模型 + 单进程网关 + Tauri 桌面壳**，四个部分互相咬合：

```
Tauri 桌面壳（Rust，30 个 rs 模块，负责进程/浏览器/CUA/语音）
        ⇅  stdio 子进程
Gateway（FastAPI 单进程，79 个 router，/api/langgraph 挂载 LangGraph）
        ⇅  import 单向依赖
Harness Core（evoflow.*，51 个领域包，45.5 万行 Python）
        ⇅  SQLite（138 张表 + checkpointer）
```

它的复杂度不在"工具有多少"，而在**中间件链**：单个 Lead Agent 由 **70 个 middleware 文件**（`agents/middlewares/`，含少量共用工具模块）组装，每个 middleware 负责一段横切逻辑（记忆注入、计划守卫、工具审批、上下文压缩、子代理配额、循环检测、拖尾日志…）。理解 EvoFlow = 理解这条 middleware 链 + 三张底座（状态、持久化、流式协议）。

---

## 1. 体量与目录

| 维度 | 实测 |
|---|---|
| Python 文件 / 行数 | **1849 个 / 455,144 行**（不含 `.venv`） |
| 前端 js/ts/tsx | **3354 个 / 803,420 行** |
| Rust 桌面命令模块 | 30 个 `.rs`（`browser_embed.rs` 单文件 155KB） |
| 领域包（`evoflow/`） | **51 个** |
| Gateway router 文件 | **79 个** |
| SQLite 表 | **138 张** |
| 内置工具 | `tools/builtins` **57 个** |
| 公开 Skill | `skills/public` **84 个** |
| 前端 `src/lib` 模块 | **276 个** |

仓库顶层：

```
backend/          Python：app（应用层）+ packages/harness/evoflow（内核）
evopanel/         React 面板 + src-tauri（Rust 桌面壳）
skills/public/    84 个开箱 Skill（Markdown + 脚本）
docker/           nginx / provisioner / compose
scripts/          发布、架构守卫、提示词审计
docs/             用户文档 + 贡献者文档（repo-map / DESIGN / add-skill）
update/           自动更新清单
```

`docs/contribute/repo-map.md` 给出的边界只有两条，但极硬：

- **`evoflow.*` 不得 import `app.*`**（单向依赖）
- 运行时数据（`.evoflow/`、`backend/outputs/`、密钥）不进库

---

## 2. 后端分层：为什么它"搬不动但要学透"

`backend/ARCHITECTURE.md` 把分层写成了可执行规则，而不是口头约定：

```
Application  backend/app
   gateway（HTTP/SSE/WS、渠道、编排胶水）
        │  只能单向 import ↓
Core         backend/packages/harness/evoflow
   agents / tools / knowledge / persistence / proactive …
        │  需要 app 能力时只能用「端口」(port)
        ▼
   evoflow/runtime/ports.py（Core 定义 Protocol，app 启动时注册 adapter）
```

五条规则（R1–R5）配套 CI 守卫：

| 规则 | 内容 | 执行方式 |
|---|---|---|
| R1 | core 不得 import app，历史违规白名单**只许缩小** | `scripts/arch_ban_app_imports.py` |
| R2 | 新增二级包必须登记到领域表 | 评审强制 |
| R3 | 单包目录 ≤ ~40 个 `.py`，超了拆子包 | CI 警告 |
| R4 | 不得复用既有概念根（scheduler/exploration/memory）造新包 | 评审 |
| R5 | `packages/harness/app/` 只是测试 shim，生产禁用 | Phase 2 删除 |

**这是全仓最有移植价值的东西**：任何长期演进的 Agent 产品都会遇到"core 想调上层/上层塞满业务"的退化，EvoFlow 用 port 模式 + 只许缩小的白名单把退化成本固定住了。

---

## 3. 进程模型与启动时序（最容易被误解的部分）

Gateway 是**单 uvicorn 进程**，桌面端由 Tauri 以 stdio 子进程方式持有（`EVOFLOW_EMBED_APP_SERVER` 只是调试开关）。它不是"起了一个 Web 服务"，而是把 LangGraph **挂进同一个进程**：

```python
app.mount("/api/langgraph", LazyLangGraphMount(app))   # router_registry.py
```

启动分三段，目的是"先能活、再能用"：

1. **lifespan 立即 yield**：只注册 `/health/liveness`，uvicorn 秒级绑端口；
2. **后台任务注册 core**：`register_core_routers()` 挂 34 个"聊天首屏必需"的 router（models/agents/skills/threads/workspaces/tasks/events/chat_sessions/stream_resume/…），然后才把 `/health/ready` 翻成 ready；
3. **再后台注册 extended**：KB、observability、eval、channels、collab、apps、browser_*、mcp、orgs、v4 routes… 全部 **`optional=True`**，任何一个模块 import 失败只记日志、不把 `extended_routers_registered` 卡死（否则全站 503）。

配套的两个机制值得单独记：

- **`startup_trace`**：每个阶段打点，产出启动耗时摘要（打包版冷启动诊断靠它）。
- **`traffic_lanes.py`（三车道）**：Control / Data / Best-effort。未知 `/api/*` **默认归 Data**（新慢接口不能污染控制面）；catalog、serve-file、git、browser 日志这类可牺牲请求过载时由 `TrafficLaneMiddleware` 直接 **503 卸载**。

再看 `/health/ready` 的语义：前端 `checkBackendReady()` 之所以要看 `status==="ready" && phase!=="initializing" && extended_routers!==false`，是因为这三个字段正是上面三段启动的进度信号——**这不是随便造的壳接口，而是真实启动状态机**。

---

## 4. API 面：79 个 router 的分组逻辑

`app/gateway/routers/` 79 个文件，按体积看重心在四处：

| 模块 | 体积 | 说明 |
|---|---|---|
| `tasks.py` | 149KB | 任务/项目/子任务/产出，全站最大的业务面 |
| `debug_agent_trace.py` | 115KB | Agent 轨迹回放与调试 |
| `chat_sessions.py` | 83KB | 会话、消息、附件、检索 |
| `workspaces.py` | 79KB | 工作区文件树 + PTY |
| `agents.py` | 64KB | 自定义 Agent / 员工配置 |
| `channels.py` | 55KB | IM 渠道配置与投递 |
| `models.py` | 45KB | 模型/套餐/凭据 |

按职责可归六组：

1. **会话与流式**：`chat_sessions`、`events`、`stream_resume`、`runs`、`v4/*`
2. **Agent 与能力**：`agents`、`skills`、`tools`、`mcp`、`plugins`、`ui_extensions`
3. **任务与协作**：`tasks`、`collab`、`items`、`plans`、`goal`、`apps`
4. **知识与记忆**：`knowledge`、`knowledge_owned`、`memory`、`assets`、`task_memory`
5. **连接与外部**：`channels`、`a2a`、`meetings`、`browser_*`、`cua_bridge`、`mcp_server`（对外的 MCP 服务端）
6. **平台治理**：`identity`、`organizations`、`license`、`audit`、`usage`、`eval`、`observability`、`security_settings`

### 4.1 v4 conversation：新一代聊天线协议

`app/gateway/v4/` 是当前主聊天链路，和老的 AG-UI 双轨并存：

```
POST /api/v4/sessions                     分配投影 session（writer + seq + logEpoch）
GET  /api/v4/sessions/{sid}/snapshot      当前快照帧
GET  /api/v4/sessions/{sid}/stream        SSE 增量（支持 afterSeq 断点续传）
POST /api/v4/conversation/subscribe       面板订阅面
```

关键实现：`agui_mirror.py`（104KB）把 LangGraph 的 AG-UI 事件**镜像投影**成 v4 帧；`agui_to_v4_projector.py` 做纯转换；`coalesce.py` 合并高频 delta；`hydration.py`（48KB）负责冷启动时把历史消息"灌"回 UI。

这套设计的价值：**协议与执行解耦**。执行侧仍是 LangGraph 原生事件，UI 侧只认 v4 帧，因此可以灰度、可以换执行器而不动前端。

### 4.2 流式编码栈

`app/gateway/` 下同时存在三套编码器：

- `agui_stream_encode.py` / `agui_stream_normalizer.py`（42KB）
- `openai_stream_encode.py` / `openai_stream_normalize.py`（OpenAI 兼容出口）
- `sse_ui_normalize.py`（**114KB**，UI 专用归一化，全仓最大的单文件之一）

说明它在"同一份执行事件 → 三种客户端协议"上有真实工程投入，而不是前端直接吃后端事件。

---

## 5. Agent 引擎：一个 Lead Agent + 70 个中间件

### 5.1 图定义

`backend/langgraph.json` 只注册两个图：

```json
"graphs": {
  "lead_agent": "evoflow.agents.lead_agent.agent:make_lead_agent",
  "goal_agent": "evoflow.agents.goal.goal_graph:make_goal_graph"
}
```

checkpointer 走 `agents/checkpointer/async_provider.py:make_checkpointer`（SQLite）。

`make_lead_agent(config, runtime)`（`lead_agent/agent.py`，约 2000 行）最终就是一次 `create_agent(...)`：

```python
create_agent(
    model=create_chat_model(name=..., thinking_enabled=..., invocation_kind="main"),
    tools=tools,                    # 按场景/intent 动态裁剪
    middleware=_build_middlewares(effective_config, model_name=...),
    context_schema=LeadAgentRuntimeContext,
    system_prompt=apply_prompt_template(...),   # 逐块拼装，中英双份
    state_schema=ThreadState,
)
```

三个要点：

- **提示词是拼装出来的**，不是一段常量：`prompt.py`(100KB) + `prompt_blocks_zh.py`(16KB) + `prompt_dynamic_zh.py`(13KB) + `plan_prompt_blocks_zh.py`，按语言、场景、mission_state、collab_phase、可用 skill、已加载工具名动态生成。
- **工具是动态绑定的**：`intent_tool_profile.py`(25KB) 定义 `CORE_TOOL_NAMES` / `BOOTSTRAP_TOOL_NAMES` / `NON_CORE_TOOL_GROUPS` / `TASK_SCENARIO_PROFILES`，先给最小核心集，命中场景再增量挂载——大工具集不一次性塞进上下文。
- **图有缓存**：`graph_cache.py` 用 `LeadAgentGraphCacheKey` 复用已构建图，避免每轮重建。

### 5.2 70 个 middleware 的分层（这是全项目的心脏）

按职责归类（`agents/middlewares/`）：

| 类别 | 代表中间件 | 作用 |
|---|---|---|
| 会话生命周期 | `session_run_lifecycle`、`transcript`、`checkpoint_transcript_slim`、`session_transcript_hydration` | run 起停、轨迹落库、超长轨迹瘦身 |
| 上下文工程 | `context_compaction`、`large_content_offload`、`context_files`、`context_refs_footer`、`tool_history_ager`、`large_result_store` | 压缩、外置大结果、引用页脚 |
| 记忆/知识注入 | `memory_middleware`、`memory_live_footer`、`kb_injection`、`external_memory_plugin`、`memory_runtime_control` | 把记忆与 KB 片段注入提示词 |
| 场景/意图 | `scenario_activation_sync`、`scenario_runtime_hint`、`dynamic_system_prompt`、`intent_tool_profile` | 场景切换时同步工具面与提示词 |
| 计划与守卫 | `plan_doc`、`plan_guard`、`mission_state`、`todo`、`pre_call_guardrail_agent` | 计划文档、越界拦截、任务状态 |
| 工具治理 | `tool_approval`（4 个变体）、`tool_timeout`、`tool_error_handling`、`tool_surface_lock`、`tool_binding_sync`、`invalid_tool_call`、`dangling_tool_call` | 审批、超时、错误自愈、工具面锁定 |
| 子代理配额 | `subagent_limit`、`subagent_turn_limit` | 并发与轮次上限 |
| 协作 | `collab_phase`、`collab_lifecycle_stage`、`collab_cycle_trace`、`session_child_works_live_footer` | 协作阶段状态机 |
| 成本与观测 | `token_usage`、`run_latency_timing`、`round_trace`、`loop_detection`、`model_fallback` | 计费、延迟、环检测、降级 |
| 交互 | `clarification`、`clarification_answers`、`title`、`view_image`、`uploads`、`task_notification_prefix` | 澄清问答、标题生成、图片理解 |

**设计哲学**：Agent 行为不是写在提示词里的"请记得…"，而是写成中间件里的**硬约束**。这也是为什么它能跑长任务不失控。

### 5.3 Goal 模式（第二个图，独立闭环）

`agents/goal/` 不是"更长的一次对话"，而是一个**控制器**：

- `goal_controller.py` + `goal_state.py`：目标状态机（进行中/待判定/达成）
- `goal_auto_continue_middleware.py`：达标前自动续跑
- `goal_reply_interpreter.py`：**由判定模型**判断是否完成（`goal_report` 工具已退役，避免模型自证）
- `goal_trace_log.py`：全过程留痕

这条线是"任务能跑到自然结束"的关键——不是靠轮次上限，而是靠判官。

### 5.4 子代理与 A2A

- `subagents/`：`registry`（注册）、`executor`（执行）、`runtime_guard`（护栏）、`detached_poll_scheduler`（脱离父会话轮询）、`builtins`（内置子代理）
- `a2a/`：Agent-to-Agent 会议协议（card、orchestrator、adapter），对应表 `evoflow_a2a_tasks` / `evoflow_a2a_external_agents`
- `subagents` 的配额由 middleware 强制（并发上限 + 单代理轮次上限），外部 Agent 走 A2A 而不走内部工具。

---

## 6. 工具系统：三层 + 沙箱 + 审批

```
tool_catalog.py        统一目录、开关、可见性
  ├─ builtins/ (57)    业务工具（搜索、文件、终端、浏览器、媒体、代码…）
  ├─ host_direct/      宿主机直连（绕过沙箱的受控文件/终端能力）
  └─ zcode_port/       从 ZCode 移植的工具面
```

配套的横切层：

- **`sandbox/`**：`NoopSandboxProvider`（默认）/ 真实沙箱；`config.yaml` 里 `sandbox.use` 可切
- **`execution_security/`**：Windows `restricted-token` 档、审批 `on-request`、profile `workspace`
- **审批体系**：`evoflow_tool_approvals`、`evoflow_tool_approval_grants`、`evoflow_tool_approval_audit` 三表 + `tool_approval_*` 四个 middleware（拦截/放行/重放/续跑）
- **结果治理**：`tool_output_truncation`、`large_result_store`（大结果外置为引用）、`config.yaml` 的 `tool_results` 分层（800/1500 token 两档 + 历史尾部预算 6000）
- **本地调度器**（`scheduler/`）：`agent_orchestration.default: hybrid`，把 read/search 走本地调度、搜索后并行读、编辑后 lint 等做成策略开关
- **代码索引**（`code_index/`）：tree-sitter + LSP、依赖图、增量、watcher（`config.yaml` 开了一整套）
- **MCP 双向**：`mcp/` 作为客户端接外部 server（`evoflow_mcp*` + `mcp.py`），`routers/mcp_server.py` 又把自身能力暴露成 MCP server

---

## 7. 记忆与知识：四套不同的东西

很多产品把"记忆"混成一坨，EvoFlow 分得很清：

| 系统 | 包 | 语义 |
|---|---|---|
| 会话内记忆 | `memory/` | facade + consolidate + episodes + namespace；短期事实、召回快照 |
| 资产化记忆 | `assets/`（124 文件） | **5 类实体资产**：记忆 / 过程 / 反思 / 技艺 / 画像（`memory_*`、`craft.py`、`promote.py`、`soul_summary.py`、`affect_mirror.py`、`user_profile_dims.py`） |
| 知识库 | `knowledge/` | vault / owned wiki / chunker / llm_indexer / embedding / vector |
| 心智图 | `exploration_graph/` + `exploration/` | 任务过程中的节点-边结构（`evoflow_exploration_nodes/edges/ops`），用于"边做边建图" |

`working_memory`（32 条上限、页脚注入 12 条）与 `summarization`（阈值 15564 token、头部保护 3 条、尾部 20 条、工具轮 3 轮）在 `config.yaml` 里都是显式参数——**上下文是被工程化管理的资源**，不是靠提示词"请注意长度"。

反思（`reflection/`）与演进提案（`evoflow_evolution_proposals`）构成"自我进化"闭环：执行 → 提炼 → 提案 → 采纳。

---

## 8. 组织模型：Agent 是"员工"，不是"会话"

这是 EvoFlow 与通用 Agent 产品最大的产品级差异，落在表结构上：

```
evoflow_principals / evoflow_principal_identities   主体与身份
evoflow_orgs / evoflow_departments / evoflow_groups  组织与部门
evoflow_org_registry / evoflow_org_artifacts /
evoflow_scope_members / evoflow_acl_grants           可见性与授权
evoflow_person_state / _affect / _relations /
_commitments / _dream_log / _memory_entries          个体状态、情绪、关系、承诺
evoflow_proactive_roles / _initiatives / _approvals /
_cost_log / _memory / evoflow_duty_runs              主动性、值守、审批
evoflow_meetings / evoflow_meeting_turns             Agent 会议
```

配套代码：`proactive/`（43 文件，`runner.py` 149KB + `engine.py` 65KB + `decision_gate.py` 50KB）实现**心跳式主动性**：不是等用户提问，而是按角色/职责周期巡游、决策、产出、走审批、记账。

`organizations/`、`authz/`、`admin/`（37 文件）负责多租户与权限；`license/` 做发行码与商用授权校验（`evoflow_license_issued_codes` + `require_premium` 依赖）。

---

## 9. 业务运行时：任务、协作、应用

`collab/`（73 文件）是"任务编排账本"：

- `storage.py`(50KB) + 表 `evoflow_collab_tasks / _subtasks / _task_deps / _subtask_deps / _task_execution_history`
- `plan_subtasks_sync.py`：把计划文档同步成子任务图
- `task_outputs.py` / `subtask_outcome.py` / `task_progress.py`：产出与进度回写
- `app_engine.py` / `app_runner.py`(76KB) / `app_generator.py` / `app_schema.py`：**低代码应用引擎**（应用 = 可执行的多步工作流，`evoflow_apps / _app_runs / _app_revisions`）
- `peer/`：Agent 之间的协作消息（`evoflow_collab_peer_messages`）

`workflows/` 与 `automation/` 目录很小（各 2 文件），真正的实现在 `app/gateway/automation_runner.py`（93KB）+ `unattended_task_pipeline.py`（54KB）——**无人值守任务流水线**：定时/触发 → 装配上下文 → 执行 → 推送结果（`channel_result_push.py`）。

`plans/`（13 文件）+ `evoflow_plan_bindings`：套餐模型目录与绑定（"哪个模型属于哪个套餐"）。

---

## 10. 渠道：一整套 IM 产品线

`app/channels/` 不是简单 webhook：

| 渠道 | 文件 |
|---|---|
| 飞书 | `feishu.py`(**175KB**) + parse/media/format/registration/stream_bridge/coalesce/learned_chat 共 10 个 |
| 企业微信 | `wecom.py`(77KB) + registration + setup |
| 微信 | `weixin.py`(51KB) + setup + registration |
| 钉钉 | `dingtalk.py`(19.5KB) + registration |
| Slack / Telegram | `slack.py` / `telegram.py` |
| 总线 | `manager.py`(**181KB**)、`service.py`(42KB)、`message_bus.py`、`store.py`、`sse_feishu_bridge.py` |

工程细节：入站消息**合并去抖**（`feishu_inbound_coalesce`）、多媒体落库（`inbound_media_store`）、流式回推（`feishu_stream_bridge`）、推送日志（`evoflow_channel_push_log`）、每渠道的注册/回调握手。

---

## 11. 持久化：138 张表与版本策略

`persistence/schema.py`（116KB）是唯一建表处，`APP_SCHEMA_VERSION = 1`，同时保留 `_LEGACY_SCHEMA_VERSION_MAX = 142`——即：**新库走单一版本号，老库（≤142）走历史迁移链**。这是"既要能升级老用户，又不想再维护 142 个版本分支"的折中。

表按域分组（举例）：

- 会话/消息：`evoflow_chat_messages`、`_chat_pending_inject`、`_chat_shares`、`_session_participants`、`_session_compaction`、`_session_notifications`
- 任务/协作：`evoflow_collab_*`(9 张)、`evoflow_task_bundles_v14`、`_task_events`、`_task_detail_facts`、`_todos`、`_verification_rounds/steps`
- Agent/运行：`evoflow_agent_env`、`_agent_list_items`、`_mission_runtime`、`_mission_state_items/scenarios`、`_mission_subproblems`、`_session_child_works`
- 记忆/资产：`evoflow_person_*`(6)、`_experience_entries`、`_asset_memory_runs`、`_evolution_proposals`、`_soul_changelog`
- 知识：`evoflow_kb_chunk/dataset/folder/source_file`
- 主动性：`evoflow_proactive_*`(5)、`_duty_runs`、`_role_push_bindings`
- 治理：`evoflow_principals`、`_acl_grants`、`_api_tokens`、`_audit`、`_usage_events`、`_sandbox_audit`、`_tool_approval_*`
- 评估：`eval_*`(6 张)

68 个 repository 文件，最大 `chat_message_repositories.py` 99KB。**统一仓储层**使得路由层不直接写 SQL。

---

## 12. 稳定性工程（最容易被抄漏的部分）

这套系统长期跑无人值守任务，因此大量代码在"防死"：

| 机制 | 位置 |
|---|---|
| 僵尸 run 清理 | `zombie_run_sweeper.py` |
| run 状态对账 | `run_status_reconcile.py`(29KB) |
| 工作流对账 | `workflow_reconcile_runner.py` |
| 挂死诊断 | `hang_diagnostics.py`(24KB) + 路由版 |
| 启动追踪 | `startup_trace.py` |
| 生动预占 | `interactive_run_preempt.py` |
| 取消支持 | `task_cancel_support.py` + `cancellation/` |
| 数据留存 | `data_retention_runner.py`（log 7 天 / obs 90 天 / checkpoint 保留 5 个） |
| 冷启动预热 | `cold_start_prewarm.py` |
| 流量车道 | `traffic_lanes.py` |

前端侧对应：`client_perf.ts`、`browser_perf_probe.ts`、`live-stream-path` 相关测试。

---

## 13. 前端 EvoPanel：三层 UI 并存

`evopanel/src` 同时存在三种界面实现，这是历史演进的化石层：

```
src/main.js (路由/装配，1200+ 行) + src/router.js（自建 hash 路由 + boot splash）
  ├─ src/pages/*.js      vanilla DOM 页面（models/agents/workflow/settings…）
  ├─ src/react/chat-app  React 聊天主界面（17 个子域：session/stream/composer/shell/collab/plan-dock/right-stage…）
  └─ src/react/v4        v4 协议新聊天面（transport / timeline / wire-sse-parse / goal）
```

`src/lib` 276 个模块，几个关键的重型文件：

| 文件 | 体积 | 作用 |
|---|---|---|
| `ws-client.js` | **361KB** | 所有实时通道（含 SSE/WS、线程/面板流、重连） |
| `chat-normalize.js` | 199KB | 后端事件 → UI 消息模型归一化 |
| `tauri-api.js` | 170KB | 统一 API 出口（runtime 覆盖 → 同源 → Tauri invoke） |
| `page-help.js` | 136KB | 页面级通用能力 |

技术栈：React 19 + Tailwind 4 + zustand + Radix；状态按"Store / Service / Reducer"分工（与 Trail 的规则同源）。

### 13.1 设计系统（可直接借鉴）

`docs/contribute/DESIGN.md` 是一份**给 Agent 看的设计规范**，明确：

- 字号双刻度迁移（新 `--ef-text-*` 派生自单一基座 `--ef-font-size`，用户滑块 0.85–1.5 一次联动两套刻度）
- 圆角按容器嵌套递减（12/10/8/6，仅输入壳/弹窗/Toast 允许 14）
- 轨迹角色色固定五色（user / assistant / reasoning / tool-call / tool-result）
- 流式期禁用旋转 loading（改文案扫光），避免长任务渲染开销
- 折叠内容延迟 300ms 卸载（Radix 高度变量竞态）

这套东西的价值在于：**它把"看起来一致"变成了可校验的令牌约束**（`npm run lint:font-size` 统计硬编码，约 1522 处待迁）。

### 13.2 桌面壳

`src-tauri/src/commands/` 30 个模块，重心：

- `browser_embed.rs`（155KB）、`browser_cdp.rs`（63KB）、`browser_cdp_server.rs`：内嵌浏览器与 CDP 控制
- `backend.rs`（80KB）、`gateway.rs`：Gateway 子进程生命周期与端口协商
- `ui_extensions.rs`（43KB）：UI 扩展
- `assistant.rs`、`voice_overlay.rs`、`cua_glow_overlay.rs`、`wake_kws.rs`：语音唤醒/悬浮层/计算机操作可视化
- `app_server.rs`：以 stdio 子进程持有 Python app-server

---

## 14. Agent 工程惯例（可迁移的"软资产"）

1. **架构守卫脚本化**：import 白名单、字号 lint、提示词漂移守卫（`prompt_drift_guard.py` 检出退役工具名与指向不存在路径的承诺）。
2. **提示词审计器**（`scripts/prompt-audit/prompt_audit.py`，stdlib-only，L1/L2/L3 分层）：把提示词当代码审。
3. **分支/检查约定**：PR 必须绿；不接受"方向对、后面再说"。
4. **Skill 优先**："教 Agent 做一件新业务事 → 先写 Skill，不要先加核心 tool"（直接写在 repo-map）。
5. **长任务铁律**：禁止前台 `| tail` 干等，必须后台 + 日志 + 轮询产物（`.cursor/rules/long-running-shell.mdc`）。

---

## 15. 对 Trail 的真实可迁移性（分层结论）

不要幻想着"整个搬过来"。按代码性质分四类：

### A. 可以直接吸收（语言无关，落成规则/结构）
- 单向依赖 + port 模式（core 不依赖 app）
- 启动三段式 + `/health/ready` 状态机语义
- 流量三车道与 503 卸载
- 中间件式横切治理（把"记得做某事"变成强制中间件）
- 设计系统令牌（字号基座、圆角层级、轨迹五色）
- Skill 优先原则、提示词审计/漂移守卫
- 数据留存与僵尸回收策略

### B. 需要转译（Python/LangGraph → Rust/Node/pi 运行时）
- Lead Agent 中间件链的**清单与顺序**（70 个里挑 ~20 个核心，用你的运行时重写）
- Goal 判官闭环（判官模型 + 自动续跑 + 轨迹）
- 工具审批四态（拦截/放行/重放/续跑）+ 审计三表
- 上下文工程参数（分层截断、尾部预算、外置大结果）
- 子代理配额与 detached poll
- v4 投影协议（快照 + seq + afterSeq 续传）

### C. 只能借理念，不能搬实现（强 Python 生态 / 强产品耦合）
- 知识库索引链（sentence-transformers / tree-sitter / LSP / 向量库）
- 138 张表的企业组织模型（对你当前体量是负债）
- 六大 IM 渠道（每人月级维护成本）
- proactive 心跳引擎（依赖组织模型才有意义）
- 低代码 Application 引擎（`app_runner` 76KB，独立产品级）

### D. 明确不要搬
- 175KB 的 `feishu.py`、181KB 的 `manager.py` 这类单体
- vanilla `pages/*.js`（innerHTML 拼装 + 自建 api/toast）
- Tauri 三层 UI 并存的结构

---

## 16. 如果要做"像 EvoFlow 一样的工作台"，最小可信切口

按依赖顺序，五步内能形成可验证闭环：

1. **协议先行**：定义"快照 + 增量 seq + 续传"的会话投影协议（对应 v4），UI 只认这个。
2. **一条中间件链**：会话生命周期 → 上下文裁剪 → 工具审批 → 轨迹落库，四件先做，其余后补。
3. **工具面锁定**：核心集 + 场景增量绑定（对应 `intent_tool_profile`），避免一次性暴露全部工具。
4. **Goal 判官**：自动续跑 + 判定模型 + 上限硬约束（三者缺一就会跑飞或早停）。
5. **健康状态机**：`liveness / ready / phase / extended` 四信号，前端占位态直接映射，不再靠猜。

这五步做完，才谈"整站接管 UI"——否则就是壳。

---

## 17. 法务与归属（不能省）

- `LICENSE`：**PolyForm Noncommercial 1.0.0**（非商业用途授权）
- `NOTICE`：Copyright (c) 2026 景银泰 (EvovexAI)，保留所有权利；商用授权 `cloud@evovexai.com`
- 品牌 `EvoFlow` / `EvoPanel` / `EvovexAI` 与 Logo **需单独许可**，不得沿用
- 上游传递义务：DeerFlow（MIT，Bytedance/DeerFlow Authors）、ZCode（Apache-2.0，Copyright 2026 Z.AI Co., Ltd，见 `evopanel/src/zcode-*`）

任何"派生/借鉴"都必须：保留 NOTICE 归属、产品名与品牌完全隔离、不对外宣称是 EvoFlow。

---

## 18. 一句话总账

EvoFlow 真正的技术资产是三样：**单向分层的 core**、**70 个中间件的 Agent 治理体系**、**快照+增量的会话投影协议**。
它的重量级业务面（组织模型 / 六渠道 / 低代码应用）是产品护城河，不是移植收益。
所以正确姿势是**吸收治理骨架 + 转译执行内核**，而不是把界面挂上去。
