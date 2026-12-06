# 多工作台体系 · 智能体编排工作台（EvoFlow 移植）方案（定稿）

- Status: Approved direction（实现前仍需补 ADR 与 schema 评审）
- Date: 2026-11-30
- 替代: 初版评审稿 `evo-flow-workbench-integration-plan.md` 中的 A/B/C 路线讨论
- 关联约束: `AGENTS.md` §3 行为保持、§4 架构边界、§12 测试基线；ADR 0237（编排优先官方插件）、ADR 0126（能力页是可管理工作台）、ADR 0104（插件贡献面板视图）、ADR 0200（插件会话 API）。

> **命名口径（#78 起）**：面向用户的可切换表面称为「**工作模式 / Mode**」（避让 EvoFlow 的 "workbench" 概念）。代码标识符保持不变：`workbench` / `WorkbenchRef`、IPC 通道、`features/workbench` 目录、CSS 类 `workbench-*`、偏好键 `pi.desktop.workbench`、契约键 `contributes.workbenches` 均保留。Trail 原生通用 UI 词（如「内嵌导入工作台」「项目存档工作台」）属既有设计词汇，不在本次改名范围。

---

## 1. 已拍板决策

| # | 决策点 | 结论 |
| --- | --- | --- |
| 1 | 引入方式 | **完整移植重做（路线 B）**：不做嵌入壳/iframe，EvoFlow 的界面与概念在 Trail 内用 React 重做，后端能力对接 agent-runtime 与 host-core |
| 2 | 工作台形态 | **可插拔多工作台框架（方案 A：插件提供工作台，宿主加最小出口）**：宿主只内置「普通工作台」默认表面，并提供侧栏列表 + 主区挂载这一最小出口；工作台清单来自已加载插件的 `contributes.workbenches` 贡献声明，工作台 UI 不写死在宿主代码里；后续第三方工作台同样以插件形式挂入 |
| 3 | 数据共享 | 编排工作台一期**共享**默认工作台的模型配置、资产（记忆/技能/子智能体）与会话，不另起账号体系 |
| 4 | 功能范围 | **EvoFlow 功能全量移植**（编排 / 组织人事 / 知识资产 / 自动化与渠道 / 治理运营 / 扩展市场）；岗位、审批、部门、IM 渠道不裁剪；任务 / BOT / 部门三类会话都要有。商业化外壳（license 激活、付费墙）按 Trail 自身许可另行处理，不照搬 |
| 5 | 分发方式 | **整个 EvoFlow 作为 Trail 的一个完整工作台插件**：基础包只带宿主与普通工作台；编排工作台是市场里的**单个插件包**，安装后侧栏出现该工作台、选中后项目页面整体切换为 EvoFlow 全套界面，卸载即恢复普通工作台。**GitHub 仓库兼作元数据库（catalog）与包仓库（Release 资产）**。插件内部不再拆成多个可独立下载的小模块 |
| 6 | 命名 | 现有侧栏体系 = **普通工作台**；新插件工作台 = **智能体编排工作台** |

## 2. 现状基线

### 2.1 Trail（宿主）

- 技术栈: Electron + React + Zustand；Rust host-core 持久化；Node agent-runtime 执行 Agent。
- 页面路由: `stores/app-state.ts` 的 `page` 枚举；`AppShell.tsx` 按页懒加载；`Sidebar.tsx` 为导航入口。
- 插件体系已具备: manifest 声明 `views[]`（独立 HTML 视图）、`sessionSources[]`（会话来源）、`agentTools`、`skills`、`services`、`bus`、`mcpServers`、`providers`、`settings`、`themes`；权限按声明授予，卸载即回收注册。
- 市场分发: 官方 catalog（`catalog.json`）解析安装，包 URL 可来自批准的 GitHub 仓库/Release，下载校验 digest；本地官方目录 `plugins/market/catalog.json`。
- 不可突破的红线:
  - Renderer 不直连 SQLite；持久化只归 host-core。
  - 不在 Renderer 或插件里跑 Agent 循环；编排执行走 agent-runtime。
  - 插件不绕过文件/网络/Shell/凭据权限闸门。

### 2.2 EvoFlow（被移植对象，全量清单）

- 前端 `evopanel`: Tauri + Vite，71 个页面；后端 `backend`: Python FastAPI + LangGraph，自带独立存储。**移植只取产品概念、交互与数据语义，不搬运 Python 运行时；后端能力在 Trail 内对接 agent-runtime 与 host-core。**
- 全量功能分组（对应 `evopanel/src/pages` 与 `backend/app`）:

| 分组 | 功能项 |
| --- | --- |
| 对话与编排 | 指挥台对话、Plan、Goal；任务中心（进行中 / 已完成、详情、取消回收）；工作流（解析→生成→校验→交付节点，手动 / 定时 / Webhook 触发，成功率与运行记录）；应用中心（固定业务工作流编排、试跑、历史）；自动化（定时规则、推送、运行历史） |
| 组织人事 | 智能体员工 / 岗位（职责、能力包、状态、在岗与完成统计）；部门树与成员归属；BOT 档案与渠道绑定；`#任务` / `#BOT` / `#部门` 三类会话分组；专家 / 岗位画像；员工值班、委派、审批与汇报 |
| 知识与资产 | 知识库（检索、文档列表、向量检索耗时）；记忆 / 经验沉淀；技能；工具；资源中心；资源市场与资源包；代码索引；媒体素材；资产备份 |
| 渠道与集成 | IM 渠道（飞书 / 微信 / 企业微信 / 钉钉 / Slack / Telegram，App ID / Secret、chat_id、岗位机器人名册、入站消息）；邮件；MCP 连接器与服务管理；插件 / 扩展；远程访问；联网搜索 |
| 治理与运营 | 模型配置；联网搜索；快捷键；安全中心；远程访问；企业 SSO；用户权限；使用统计；系统日志；操作审计；通用设置；关于 / 登录 |
| 商业化外壳（不照搬） | license 激活、付费档位、试用倒计时等营收壳；Trail 沿用自身 PolyForm NC 许可与授权流程，不复制 EvoFlow 的计费界面 |

> 移植边界: 上述功能在 Trail 内重做时，持久化归 host-core、执行归 agent-runtime；与 Trail 现有资产中心、模型目录、技能 / 子智能体能力合并去重，不保留两套平行实现。

## 3. 目标架构

### 3.1 工作台注册表（宿主新增契约）

在宿主侧引入「工作台（Workbench）」一等概念，作为插件可贡献的新单元，挂在现有 `views` + `sessionSources` 之上:

```text
contributes.workbenches?: PluginWorkbenchContrib[]

type PluginWorkbenchContrib = {
  id: string;                        // 插件内唯一
  title: string | { en; "zh-CN" };
  icon?: string;
  entry: string;                     // 工作台主视图 HTML/React 入口
  sessionSource?: string;            // 绑定 contributes.sessionSources 的 id
  order?: number;
  capabilities?: string[];           // orchestration / approval / im / knowledge ...
  defaultRoute?: string;             // 工作台内部默认二级页
};
```

- 宿主侧栏「工作台」分组由注册表动态枚举: 内置普通工作台置顶，其后是已安装插件贡献的工作台。
- 工作台与插件生命周期一致: 启用插件 → 注册工作台；卸载 → 入口与会话来源一并回收。
- 该契约是对现有插件清单的扩展，**落地前需新增 ADR** 记录工作台贡献模型、权限边界与向下兼容。

> **已落地（P0 出口 + 主视图挂载链路）**：`contributes.workbenches` 的 SDK 类型与清单校验；shared `PluginWorkbenchMeta` 与 `pluginWorkbenches` IPC 通道；宿主 main 按权限/项目激活/入口存在性收集工作台；renderer store 拉取并合并「内置普通工作台 + 插件工作台」，侧栏动态枚举、切换状态持久化，插件卸载后选中项回退默认。新增 `pluginWorkbenchOpen` 通道与 `WorkbenchSurface` 主区挂载组件，复用现有 `PluginViewHost` 整页 `WebContentsView`，bounds / 显隐 / 插件重载重开与既有视图一致；选中插件工作台后由 surface 打开隔离页面，打开失败进入空态。内置演示插件 `pi.workbench-demo` 已移入 `apps/desktop/test/fixtures/plugins/workbench-demo/`，仅作桥接契约的测试夹具，不再随安装包发布；1.0.6 起编排模式由 Trail 原生页面承担。演示页内导航已按 §3.4 分区搭好占位（指挥台 / 任务中心 / 工作流 / 员工岗位 / 部门 / 知识库 / 自动化规则 / IM 渠道 / 治理审批），首屏落在 `defaultRoute` 声明的 `console`，各分区为空态，内容待 P1 移植。
>
> **已落地（契约扩展字段）**：`sessionSource`（绑定 `contributes.sessionSources[]` 已声明 id，SDK 校验存在性与格式）、`capabilities`（非空字符串数组）、`defaultRoute`（非空字符串）已进 SDK 类型与校验、`PluginWorkbenchMeta`、main 收集透传链路与 renderer 注册表条目，并配单测；演示插件 manifest 已声明一个编排会话来源并在工作台上绑定。
>
> **已落地（P1 首屏只读总览）**：演示工作台指挥台分区经面板桥拉取 `models.list` / `assets.summary` / `session.getActive`，展示模型数、资产条目数、当前会话存在性三张计数卡；通道独立降级，权限不足或桥缺失时回退占位。资产明细不在工作台内平行展开，仍归宿主资产中心（见 §4 去重口径）。演示插件 manifest 补声明 `models.list`、`assets.read` 权限。
>
> **已落地（P1 编排域 schema 先行）**：host-core v30 落地四张编排域表 `orchestration_roles / orchestration_departments / orchestration_tasks / orchestration_approvals`（SQLite，IF NOT EXISTS DDL 复用 fresh 与迁移路径），`migrate_v29_to_v30` 迁移带备份、事务、`user_version` 升级与 fresh / 一次性升级 / 既有数据保留三类测试；本轮只落表结构，岗位/部门/任务/审批的 RPC CRUD 随 P1 功能落地。跨实体弱关联不加 CASCADE FK，由归属服务显式回收。
>
> **待后续阶段**：工作台内部二级路由与开机动画；编排域 RPC CRUD 与 P1 分区内容；整页视图与主区 topbar / 横幅 / 右侧面板的层级与显隐协调（需在真实 Electron 运行时验证）。
>
> **实机复核（boot 探针）**：冷启动探针经 `pluginWorkbenches` 通道回读清单，已确认内置演示编排工作台被宿主收集并返回 `pi.workbench-demo/orchestration`（该夹具现已移出发布包）；探针新增 `workbenches` 结构校验。整页 WebContentsView 的挂载、bounds 与层级显隐尚未在 GUI 点选验证。

### 3.2 代码划分

```text
宿主（apps/desktop + host-core）
  src/features/workbench/
    ├── workbench-registry.ts        # 工作台枚举、排序、启用状态
    ├── workbench-state.ts           # 当前工作台、切换历史、加载/错误态
    ├── WorkbenchSwitcher.tsx       # 侧栏工作台分组与切换
    ├── WorkbenchSplash.tsx         # 进入编排工作台的启动动画与回退
    └── shared-api/                  # 给插件的只读共享上下文：模型/资产/会话
  electron/main/
    └── workbench-ipc.ts            # 受控 IPC：工作台视图挂载、状态、清理
  crates/host-core/
    ├── 编排域 schema（岗位/部门/任务/审批/BOT/IM 绑定/工作流/自动化/知识库）
    └── 对应 repository 与迁移

插件（独立仓库，GitHub Releases 分发；完整目录骨架见 §3.4）
  trail-workbench-orchestration/
    ├── manifest.json                # contributes.workbenches / sessionSources / agentTools ...
    ├── main.js / renderer/          # 宿主侧入口 + 工作台前端
    ├── skills/                      # 编排相关技能（如岗位说明、流程模板）
    └── README / LICENSE / UPSTREAM 归属声明
```

### 3.3 共享边界（一期共享模型 / 资产 / 会话）

| 资源 | 编排工作台访问方式 | 边界 |
| --- | --- | --- |
| 模型配置 | 经宿主只读 API 读取服务商 / 模型列表与当前绑定 | 凭据不进插件；新增 / 修改服务商走宿主设置 |
| 资产（记忆 / 技能 / 子智能体） | 只读引用，可在编排任务中调用 | 资产的增删改仍走资产中心；插件产出的经验按既有资产回写通道沉淀 |
| 会话 | 复用 `sessionSources` 机制，编排会话挂在独立来源下，与普通会话可区分 | 会话持久化归 host-core；插件不另建会话存储 |
| 文件 / 网络 / Shell | 沿用现有权限闸门与沙箱 | IM 发送、Webhook、远程访问属高风险，安装时单独授权 |

> **已落地（共享上下文只读）**：模型只读 `pi.models.list`、会话只读 `pi.session.*` 既有；本次补资产只读 `pi.assets.summary`（权限 `assets.read`），返回技能 / 子代理 / 记忆的目录级摘要（id / name / description / enabled），不下发正文、本地路径、作用域与内部状态，桥接无写路径。数据源复用宿主既有 `skills.list` / `agents.list` / `project.memory.get`；增删改仍归资产中心。
>
> **视图侧通道现状（调研结论）**：隔离工作台页面与插件 main 子进程是两个环境。页面经 preload `plugin-panel.js` 暴露的 `window.pluginBridge.invoke(channel, payload)` → 主进程 `pi-plugin-panel-invoke` → `runtime.invokePanelBridge`；该桥分两类：`PANEL_SKILL_CHANNELS` 转发给子进程 `panel.invoke`，其余走宿主 `hostApi` 直连 switch（ui / fs / theme / plugin / workspace / app 等）。面板桥已转发只读通道 `models.list`、`session.getActive`；本次补 `assets.summary` 转发到同一 `dispatchHostCall`（权限闸门、裁剪、审计复用一处）。会话列表与会话正文仍未对视图页开放，需要时按 `session.read.own` 口径单独评估。

### 3.4 插件骨架（沿用 Trail 现有插件机制）

编排工作台就是 Trail 的一个标准插件，形态对齐内置插件（如 `pi.file-manager`）：一份 `manifest.json` 声明贡献，`main` 为宿主侧运行时入口，`renderer` / `views` 挂载工作台界面，运行时能力由宿主与 plugin-sdk 提供，不随包携带。

**编排工作台插件目录骨架**

```text
trail-workbench-orchestration/
├── manifest.json              # 清单：含 contributes.workbenches / sessionSources / agentTools / skills
├── package.json               # 构建脚本、版本、peer 宿主范围
├── main.js                    # 宿主 / sidecar 入口：工具、技能、服务、总线（经 host RPC，不直连数据库）
├── renderer/                  # 前端源码（TS/TSX）
│   ├── index.tsx              # 工作台挂载入口
│   ├── console/              # 指挥台
│   ├── tasks/                 # 任务中心、任务详情
│   ├── workflow/              # 工作流编排与运行记录
│   ├── employees/             # 智能体员工、岗位、值班
│   ├── departments/           # 部门、BOT、#任务/#BOT/#部门 会话分组
│   ├── knowledge/             # 知识库检索与条目
│   ├── automation/            # 自动化规则与历史
│   ├── channels/             # IM 渠道绑定与名册
│   ├── governance/            # 权限、安全、统计、设置
│   ├── components/  hooks/  lib/
│   └── locale/                # en / zh-CN 文案
├── skills/                    # 编排技能（岗位说明、流程模板等 markdown）
├── assets/  icon.svg
├── README.md  LICENSE  UPSTREAM.md  CHANGELOG.md
└── tests/
```

**manifest 草案**（在现有 Trail schema 上扩展 `contributes.workbenches`）

```json
{
  "schemaVersion": 1,
  "id": "trail.orchestration",
  "name": "Orchestration Workbench",
  "version": "0.1.0",
  "description": "EvoFlow-style agent orchestration workbench: console, tasks, workflows, employees, departments, knowledge and channels.",
  "author": "CharonZou",
  "icon": "assets/icon.svg",
  "main": "main.js",
  "renderer": "renderer/index.tsx",
  "engines": { "piDesktop": ">=0.1.0" },
  "activationEvents": ["onStartup"],
  "contributes": {
    "workbenches": [
      {
        "id": "orchestration",
        "title": { "en": "Orchestration Workbench", "zh-CN": "智能体编排工作台" },
        "icon": "orchestration",
        "entry": "renderer/index.tsx",
        "sessionSource": "orchestration-sessions",
        "order": 20,
        "defaultRoute": "console"
      }
    ],
    "sessionSources": [{ "id": "orchestration-sessions", "label": { "zh-CN": "编排会话" } }],
    "agentTools": [],
    "skills": ["./skills/"]
  },
  "permissions": ["ui.view", "agent.tool.register"],
  "net": { "domains": [] }
}
```

- 分层边界: `main` 只通过宿主 RPC 读写，不直连 SQLite；`renderer` 只渲染与派发受控动作；重活执行走 agent-runtime。
- 构建: TS 编译 / 打包后产出不可变插件包；`UPSTREAM.md` 记录派生自 EvoFlow（PolyForm NC）的归属与许可。

## 4. 编排域数据模型（host-core 新增，需 schema 版本与迁移）

一期全量落地，下列实体由 host-core 拥有，Renderer 只通过契约读取:

- **岗位 / 智能体员工**: 岗位名、职责、能力包、状态（撰写中 / 空闲待命 / 等待派单）、所属部门、绑定模型、在岗统计。
- **部门**: 部门树、成员（员工 / BOT）归属，对应 `#部门` 分组。
- **BOT**: BOT 档案、关联岗位、渠道绑定，对应 `#BOT` 会话。
- **任务**: 标题、来源（指挥台 / 工作流 / 自动化）、状态、步骤、负责人、审批记录、产物、时间线。
- **审批单**: 环节、提交人、审批结论、闸门状态；未审批不进入下一环节。
- **工作流**: 节点（解析 / 生成 / 校验 / 交付，可扩展）、触发方式（手动 / 定时 / Webhook）、成功率、运行记录。
- **自动化**: 定时规则、流程、推送渠道、运行历史。
- **知识库条目**: 文档归属、向量检索元信息（耗时 / 条目数），与现有资产记忆打通。
- **IM 渠道绑定**: 渠道类型、App ID / Secret（加密存储）、chat_id、岗位机器人名册、启用状态。
- **扩展实体（随对应功能落地）**: 邮件渠道配置、媒体素材条目、资源包 / 安装包记录、代码索引元数据、审计事件、用量统计记录、连接器配置。

迁移要求: 保留既有用户数据；新库表走版本化迁移；提供升级兼容与回滚说明（AGENTS.md §10）。

### 4.1 EvoFlow 源模型对照（P1 建表输入）

来源：`backend/packages/harness/evoflow/proactive/models.py`、`departments.py`、`work_items.py`、`chat_session.py`、`admin/approvals.py`。下表是建表字段的对照依据，不是逐字段照搬；一期只落最小列，运行期配置收进 `config_json`，避免过早扩列。

| Trail 实体 | EvoFlow 源 | 源关键字段 | 一期最小列 | 推迟 |
| --- | --- | --- | --- | --- |
| 岗位 / 员工 | `ProactiveRole` | `agent_code`(主键)、`role_name`、`position_code`(1:N 同岗多人)、`department`、`config`、`status`(active/paused/draft)、`reports_to`、`heartbeat_schedule`、`last/next_heartbeat_at` | `code`、`name`、`position_code`、`department`、`status`、`model_name`、`autonomy_level`、`reports_to`、`config_json`、`last_heartbeat_at`、`created_at`、`updated_at` | 排班/预算/KPI/记忆注入开关/IM 绑定明细（P2） |
| 部门 | `evoflow_departments` | `id`、`name`(unique)、`sort_order`、`head_agent_code`、`avatar` | `id`、`name`、`sort_order`、`head_code`、`avatar`、`created_at`、`updated_at` | 部门树父子层级（一期扁平，`reports_to` 表达汇报线） |
| 任务 / 提议事项 | `Initiative` + 工作项 Task | `id`、`role_agent_code`、`title`、`description`、`rationale`、`action_type`、`risk_level`(low/medium/high/critical)、`status`、`approval_id`、`execution_thread_id`、`round_id`、`goal`、`outcome`；工作项另有 `assigned_to`、`assigned_role` | `id`、`role_code`、`title`、`description`、`source`、`status`、`risk_level`、`assigned_to`、`created_at`、`updated_at` | 运行结果/轮次/目标产出闭环（P2 工作流打通后） |
| 审批单 | `Approval` | `id`、`initiative_id`(legacy)、`task_id`、`role_agent_code`、`channel`、`status`(pending/approved/rejected/timeout/escalated)、`decided_by`、`decided_at`、`decision_comment`、`escalation_level`、`rejection_reason` | `id`、`task_id`、`role_code`、`channel`、`status`、`decided_by`、`decided_at`、`comment`、`rejection_reason`、`expires_at`、`created_at`、`updated_at` | `escalated` 多级会签 / 升级级别、后台定时巡检调度（级别 / 路径列与巡检 tick 已随 v36 落地；并行表决、超时自动升级与风险路由待调度模型批次；`timeout` 到期扫描随 v35 落地） |
| 岗位长期记忆 | `ProactiveMemory` | `observations`、`strategies`、`focus_areas`、成功/失败计数、`last_think_summary` | **不另建表**，复用 Trail 现有项目记忆 / 资产记忆，按 `role_code` 作用域隔离 | 独立岗位记忆库（P3） |
| BOT | `ProactiveRole` + 渠道绑定 | 一期 BOT 由岗位记录 + 渠道绑定表达，不单设 BOT 档案表 | 复用岗位表 + 渠道绑定引用 | 独立 BOT 档案 / 多渠道名册（P2 IM 渠道落地时评估） |

**会话归属对照**：EvoFlow 会话键为 `proactive:<agent_code>[:<kind>:<suffix>]`，`kind` 为 `legacy / duty / task / chat`；任务会话的 `suffix` 即 `task_id`。Trail 前端 `#BOT / #任务 / #部门` 是分组口径，不对应独立会话存储：

- `#BOT` ↔ 岗位的 `chat / legacy` 会话；
- `#任务` ↔ `task` 会话，按 `task_id` 绑定；
- `#部门` ↔ 按岗位 `department` 名称聚合的成员会话，EvoFlow 无独立部门会话键。

一期会话仍复用 Trail 现有会话存储，仅追加 `role_code / kind / task_id` 关联字段（或映射表），不复制一套会话正文。

**迁移口径（对齐 host-core 现状）**：

- DDL 放领域模块的 `SCHEMA` 常量 / `schema.sql`，fresh-schema 与迁移路径复用同一批 `IF NOT EXISTS` 语句，避免新库与迁移库漂移（参照 `knowledge_activity_migration.rs` / `knowledge::SCHEMA`）。
- 新增独立 `migrate_v29_to_v30`（下一版本号）模块：备份 → 事务执行 SCHEMA → 写 `user_version` → 提交；配 fresh 库建表、回滚版本一次性升级、既有数据保留三类测试。
- `SCHEMA_VERSION`（`db.rs`）递增；既有用户数据不得因新表迁移丢失。
- 工作流、自动化、IM 渠道绑定、邮件/媒体/资源包/审计/用量/连接器等扩展实体随对应分期再落表，不在 P1 一次性建空表。

## 5. 开机动画与切换

- 进入编排工作台: `boot`（标识与骨架）→ `runtime`（等待编排域数据 / 视图就绪）→ `surface`（首屏渲染）→ `ready` 淡入。
- 任一阶段超时 / 失败: 错误态展示可诊断原因（不泄露敏感信息），提供重试与「返回普通工作台」。
- 动画复用现有 `StartupSplash` 与侧栏过渡体系；阶段等待受超时上限约束，不做无界 sleep；再次切换优先复用已挂载实例。

## 6. 模型接入 vs 插件下载（澄清）

- **模型不是插件**。DeepSeek、GLM、Qwen、Claude、GPT 等是模型服务商，接入走宿主模型目录（`models.dev/api.json`）与 provider 预设，不在插件市场下载。
- Trail 内置目录已包含 DeepSeek（`deepseek-flash` / `deepseek-v4-pro` / `deepseek-v4-flash` / `deepseek-v4-flash-vision-exp`，端点 `https://api.deepseek.com`），在 设置 → 模型 填 API Key 即可使用；GitHub 上也不需要单独的「DeepSeek 插件」。
- 插件市场下载的是**功能插件**：工作台、面板、技能、MCP 服务、渠道连接器、主题等；模型凭据始终由宿主加密保管，不进插件包。

## 7. 单插件完整工作台 + GitHub 当数据库

### 7.1 分层形态

```text
基础包（随安装包发布，不可卸载）
  ├── 宿主壳：窗口、路由、设置、权限、更新
  ├── 普通工作台：聊天、资产中心、扩展、知识库、Agent 应用、项目、定时任务
  └── 必要运行时：agent-runtime、host-core、模型目录

编排工作台插件（市场下载的单个完整插件包）
  └── 智能体编排工作台 = EvoFlow 全套功能
      （指挥台 / 任务中心 / 工作流 / 自动化 / 员工 / 部门 / BOT / 会话分组 /
        知识库 / IM 渠道 / 治理 / 扩展，全部在这一个包内）
```

- **一个插件 = 一个完整工作台**：不把工作流、知识库、IM、治理拆成可独立下载的小模块；这些只是插件内部的功能分组与代码分层。
- **安装后的页面变化**: 插件启用后，侧栏工作台分组出现「智能体编排工作台」；选中它，主内容区整体切换为 EvoFlow 全套界面（不再是普通聊天页）；切回普通工作台即恢复原 Trail 界面。
- **卸载**: 停用 / 卸载插件后，编排入口、会话来源与落盘文件一并回收，项目页面回到普通工作台。
- 未来若再加其他工作台，同样以「一个插件 = 一个工作台」的形式挂到注册表，互不影响。

### 7.2 GitHub 兼作 catalog 与包仓库

目标: 不自建后端市场服务，**用一个 GitHub 仓库同时承担「数据库」和「下载源」**。

```text
GitHub 仓库（已建：CharonZou/trail-orchestration-workbench，私有）
  ├── catalog.json              # 元数据库：插件清单、版本、digest、尺寸、权限、图标、标题（库根）
  ├── plugins/<plugin-id>/      # 插件源码（manifest / main / views）
  ├── Release 资产              # 不可变 .piplug 包（store-only ZIP），按 tag 附着
  └── README / LICENSE / NOTICE # 归属声明
```

`catalog.json` 记录编排工作台插件（v1 schema，字段 camelCase，对齐 host-core `MarketCatalogEntry` / `MarketVersion`；工作台的 `title` / `icon` / `entry` 属于插件 manifest 的 `contributes.workbenches`，不在 catalog 层）:

```json
{
  "schemaVersion": 1,
  "providerId": "official",
  "plugins": [
    {
      "id": "trail.orchestration",
      "name": "Orchestration Workbench",
      "description": "智能体编排工作台",
      "author": "Trail",
      "categories": ["workbench"],
      "versions": [
        {
          "version": "0.1.0",
          "publishedAt": "2026-12-01T00:00:00Z",
          "minTrail": ">=0.9.0",
          "shasum": "sha256:...",
          "url": "https://github.com/CharonZou/trail-orchestration-workbench/releases/download/v0.1.0/trail.orchestration-0.1.0.piplug",
          "sizeBytes": 0,
          "permissions": ["ui.view", "agent.tool.register"]
        }
      ]
    }
  ]
}
```

- **元数据来源**: 客户端拉取仓库内 `catalog.json`（GitHub raw 地址或 Release 附带清单），解析出可下载插件列表。
- **包来源**: 完整插件包放 GitHub Release 资产；catalog 的 `package.url` 为绝对 HTTPS 地址。现有市场协议已支持绝对 `https://` / `http://` / `file://` 包地址，并校验 catalog digest 与包尺寸。
- **离线 / 缓存**: catalog 与已下载包在本地缓存；网络失败时用缓存清单，安装前重新校验 digest。
- **更新**: 周期性刷新 catalog，比对已装插件版本，提示更新；更新包同样走 Release 地址与 digest 校验。

### 7.3 与现有市场机制的对接点

- 现状: 产品内市场固定读官方中心 `https://plugins.aiuo.net/catalog.json`；包可来自批准的 GitHub 镜像；`TRAIL_PLUGIN_MARKET_URL` 仅用于开发 / 测试覆盖。
- 要落地「GitHub 当数据库」需要补:
  1. 允许 catalog 源指向自托管 GitHub raw / Release 清单（设置项或受信任源白名单），保留官方中心为默认。
  2. catalog schema 增加工作台插件的分组、图标、标题与权限声明。
  3. 安装器支持单插件包的安装、更新、卸载清理与入口回收。
- 安全: 包 digest / 签名校验不可绕过；GitHub 源需在受信任列表内；凭据、密钥不进包、不进 catalog。
- **打包工具（已落地）**: `scripts/package-plugin.mjs` 把插件目录打成 store-only `.piplug`（与 host-core `marketplace/catalog.rs::make_zip` 同 ZIP 布局，method 0，无压缩），计算 SHA-256 与 `sizeBytes`，生成 camelCase catalog 版本条目；`--artifact-base-url` 产出相对包名 URL，默认产出本地 `file://` 绝对路径；`--catalog` 合并进既有清单。`scripts/package-plugin.test.mjs` 覆盖 CRC32 向量、ZIP 回读、摘要、条目合并与 manifest 校验；产物再经 `check:marketplace` 预检。独立编排仓库发布时复用同一脚本产出 Release 资产。

### 7.4 安装链路

市场浏览 / 搜索 → 拉取 catalog → 选择编排工作台插件 → 权限评审 → 下载 Release 完整包 → digest 校验 → 安装启用 → 侧栏出现工作台入口；选中后页面整体切换为编排界面；后续可更新、可卸载，卸载回收入口、会话来源与落盘文件。

## 8. 分期落地

### P0 · 工作台框架与单插件分发链路（宿主先行）

- 工作台注册表、侧栏分组、切换状态与开机动画；`contributes.workbenches` 契约与 SDK 类型。
- 共享上下文 API 打通模型 / 资产 / 会话只读；插件安装 / 启用 / 停用 / 卸载生命周期与入口回收。
- GitHub 仓库、`catalog.json`、打包脚本与 Release 下载链路：打包脚本、私有独立仓库、catalog 条目、首个 Release `.piplug` 资产已落地，资产下载后摘要 / 尺寸与 catalog 核对一致；宿主侧"拉 catalog → 安装 → 入口出现 → 卸载回收"的真机 E2E 待 P0 末段补验（host-core 安装 / 卸载生命周期已有 Rust 单测覆盖）。
- 验收: 普通工作台行为零变化；从市场安装占位插件后出现编排入口，选中后页面切换到占位编排页并可退回；卸载后入口与落盘文件回收。

### P1 · 插件内编排核心功能

- host-core 落地岗位 / 部门 / 任务 / 审批模型与迁移（BOT 一期由岗位记录 + 渠道绑定表达，不单设档案表，见 §4.1）。**状态**：v30 四表 DDL 与 v29→v30 迁移已落地；`orchestration.*` RPC CRUD 与入参校验已落地——岗位 `listRoles/createRole/updateRole/deleteRole`，部门 `listDepartments/createDepartment/updateDepartment/deleteDepartment`，任务 `listTasks/createTask/updateTask/deleteTask`，审批 `listApprovals/createApproval/decideApproval`（审批留痕不开放删除；仅 `pending` 可决策）。枚举白名单、必填与长度守卫在 Rust 侧校验，DB CHECK 仅兜底；跨实体弱关联不加 CASCADE FK。仓库层回归测试覆盖必填缺失、code 格式、超长文本、重复唯一键、删除不存在实体的 NOT_FOUND，六域 update 不存在实体同样回落 NOT_FOUND，以及审批仅 pending 可决策。任务/审批联动规则与 agent-runtime 对接随后续功能补齐。RPC 边界分发层测试经 `handle_request` 覆盖岗位/部门/任务/审批 roundtrip，并补工作流/自动化/渠道 create→list 路由分发；未知编排方法回落 `METHOD_NOT_FOUND`、必填校验回落 `INVALID_PARAMS`。
- 编排目录只读桥放行。**状态**：宿主面板桥与子进程 broker 只读白名单放行 10 个 list 方法（岗位/部门/任务/审批/工作流/工作流运行/自动化/自动化运行/渠道/渠道运行），闸门 `orchestration.read`（medium；已登记 SDK 权限清单、权限矩阵与 `PERMISSION_RISK`），经 services 层透传到 host-core `orchestration.*` RPC 并写审计。写白名单放行 23 个 create/update/delete/decide/run 方法，闸门 `orchestration.write`；桥测试显式断言两组白名单与视图只读调用通道一一对应。演示插件 manifest 同时声明 `orchestration.read` 与 `orchestration.write`。
- 演示工作台分区只读渲染。**状态**：任务中心 / 岗位 / 部门 / 治理审批分区经只读桥拉取对应 list 渲染条目（任务状态 / 风险 / 来源 / 负责人，岗位状态 / 自主级别 / 编码 / 部门 / 模型 / 汇报线，审批状态 / 渠道 / 角色等标签本地化展示），指挥台汇总在岗岗位、任务总数、待审批计数；切到分区才懒加载，空数据或桥缺失/权限拒绝时回退空态占位。创建表单、审批决策与各域删除入口已接写通路；岗位 / 部门 / 任务 / 工作流 / 自动化 / 渠道六域编辑回填已落地——行内「编辑」把条目值回填到对应表单，提交切 `update` 通道并携带主键（岗位编码编辑态锁定），可「取消编辑」退出回填。
- 指挥台、任务中心、`#任务` / `#BOT` / `#部门` 会话分组、智能体员工卡片上线。
- 编排执行对接 agent-runtime；审批闸门接入任务流程。

### P2 · 插件内工作流 / 自动化 / 知识库 / IM 渠道

- 工作流节点编排、定时 / Webhook 触发、成功率统计；自动化规则与历史。
- 知识库检索与条目展示，与资产记忆打通。
- IM 渠道：飞书 / 微信 / 企微 / 钉钉 / Slack / Telegram，逐渠道授权、消息推送与岗位机器人名册。

> **已落地（P2 数据层与定义编辑）**：host-core v31 落地 `orchestration_workflows` / `orchestration_workflow_runs`，v32 落地 `orchestration_automations` / `orchestration_automation_runs`，v34 落地 `orchestration_channels` / `orchestration_channel_runs`；工作流 / 自动化 / 渠道定义与运行记录的 RPC CRUD、列表与入参校验已落地，桥层读写白名单放行。演示工作台三分区均提供创建与行内编辑表单（回填主键后走 update 通道），运行记录只读渲染；知识库分区复用 `assets.summary` 只读展示技能 / 子智能体 / 记忆，不另建向量库。渠道凭据只落 `credential_ref` 引用，表单不采集明文 secret。工作流节点执行、定时 / Webhook 调度、IM 渠道凭据加密与消息收发、成功率统计随后续分期。

### P3 · 插件内治理与扩展、深度打通

- 治理: SSO、用户权限、安全中心、审计、使用统计、远程访问、联网搜索、快捷键。
- 扩展: 资源市场、代码索引、连接器、邮件、媒体素材、主题。
- 与普通工作台的资产回写、用量统计、主题 / 本地化对齐；性能与崩溃恢复打磨。

> **已落地（P3 治理只读与审计加固）**：审批单创建与批准 / 驳回在同一宿主事务内写入既有 `audit_log`（kind `orchestration_approval_created` / `orchestration_approval_decided`），状态转移与审计记录同提交 / 回滚；不另建平行审计表。岗位 / 部门 / 任务 / 工作流 / 自动化 / 渠道的 create / update / delete 写操作也经宿主 `audit_log` 留痕（best-effort，审计写失败不回滚已提交的状态变更，也不下发插件）。治理分区复用宿主既有 `usage.listTurns`（权限 `usage.read`）只读展示近期会话的模型与输入 / 输出 token，不另建用量表。SSO、远程访问、联网搜索、连接器、邮件外呼、媒体素材、代码索引、主题等涉及真实外呼、凭据或高风险边界的能力，待单独授权与凭据加密方案评审后落地。
>
> **已落地（审批超时骨架，schema v35）**：审批表新增 `expires_at` 截止列；create 支持可选 `expiresAt`（未来毫秒时间戳，过去 / 非未来时间被 `INVALID_PARAMS` 拒绝，缺省 NULL 表示无超时）。`listApprovals` / `decideApproval` 边界在同一事务内扫描过期 pending 审批：置 `status=timeout`、`decided_at=now`，任务回写 `rejected`（终态 `completed` / `failed` 不覆盖），逐条写 `audit_log`（kind `orchestration_approval_timeout`）；超时审批不可再决策。演示工作台审批表单提供可选超时截止时间选择，列表展示截止时间。`escalated` 多级会签 / 升级路径与后台定时巡检调度仍留后续分期。

### P4 · 执行对接与真实流程闭环（分批，慢慢来）

> **当前断点（调研结论）**：
> 1. 任务状态机缺转移守卫：通用 `updateTask` 可把任务置为任意合法枚举，终态（`completed` / `failed` / `rejected`）可被回退；审批 `decide` 已守终态不覆盖，但通用写通道未守。
> 2. `approved` 后无执行触发：任务置 `approved` 后没有拉起 agent，`executing` / `completed` / `failed` 状态当前无写入方。
> 3. 既有执行通道可复用：main 进程 `agentHost.startTurn(principal, { sessionId, admission: "queue", input: { text }, context })` 走既有会话排队；编排任务经 `orchestration_session_links` 关联会话。host-core 不直接调用 runtime，只落状态与 run 记录。
> 4. 缺执行回写：turn 终态尚未回写编排任务状态与 workflow / automation / channel run 记录。

> **分批落地顺序**：
> - **B1 后端状态机收口**（纯 host-core、可单测、不改对外契约）：定义合法迁移表；`updateTask` 拒绝非法跳转与终态回退，回落 `INVALID_PARAMS`；补状态迁移回归测试。**已落地**：合法链路 `proposed → pending_approval → approved → executing → completed/failed`；`rejected/completed/failed` 为终态不可回退；非法跨态跳转（如 `proposed → executing`）回落 `INVALID_PARAMS`；非状态字段编辑不受状态机影响。
> - **B2 执行挂钩抽象**：host-core 导出「待执行 approved 任务」清单与执行结果回写 RPC；main 层复用 `startTurn` 在关联会话拉起执行，回写 `executing → completed / failed` 并写对应 run 记录。**已落地（数据层，B2a）**：新增宿主内部只读通道 `orchestration.getTaskSession`（按 `taskId` 反查绑定 `sessionId`，无绑定返回 `null`；一期不进插件桥 read 白名单）；待执行清单复用 `listTasks({status:"approved"})`；执行状态回写复用 `updateTask` 合法迁移，运行结果复用各域 `createRun`。main 调度器拉起与终态回写见 B2b。
> - **B2b main 调度器（已落地骨架）**：终态收口点在 `agent-host-bridge.ts` 的 `endTurn(sessionId, turnId, status, error)`（`completed/failed/interrupted/canceled`）；桥层新增可选 `onTurnSettled` 回调解耦，编排回写不耦合进通用桥接。新增 `runtime/orchestration-scheduler.ts`：30s 轮询 `approved` 任务，经 `getTaskSession` 反查绑定会话，无绑定则 `session.create`（`roleCode/kind=task/taskId`，自动落 `orchestration_session_links`）创建；先置 `executing`（复用 `updateTask` 合法迁移守卫），再经既有 `queue.push` 排队一个 turn。终态回调经 `getSessionTask` 反查任务，`completed → completed`，`failed/interrupted/canceled → failed`；在途 Map 防重复派发，`stop()` 清定时器与在途记录，`before-quit` 卸载清理。装配于 `bootstrap/startup.ts`。Turn 级超时看门狗、失败重试、run 记录持久化，以及进程重启后遗留 `executing` 任务的在途恢复留 B3。
> - **B3 真实流程闭环**：审批决策结果进既有会话 / 渠道通知；执行产物回写编排任务；失败重试与超时收口。
>   - **已落地（调度器看门狗 + 遗留回收骨架）**：`orchestration-scheduler.ts` 在途记录从纯 turnId 扩为 `{ turnId, startedAt }`，时钟可注入便于测试。**超时看门狗**：本进程在途 turn 超过 `TURN_TIMEOUT_MS`（10 分钟）未 settle，回写 `failed` 并清理在途记录、best-effort 上报。**遗留 executing 回收**：进程重启后 DB 中无在途记录的 `executing` 任务，超过 `STALE_EXECUTING_MS`（10 分钟）判定为上一生命周期遗留，回写 `failed` 并上报；未超阈值的近期 executing 保留不打断。两者均复用 `updateTask` 合法迁移守卫，终态不可被覆盖。单测覆盖超时在途回写、陈旧遗留回收、近期 executing 保留。
>   - **留白**：失败自动重试（次数上限 / 退避）；审批决策结果进会话 / 渠道通知（依赖 D2 渠道层）；执行产物 / 摘要回写任务；turn 级取消与中断的精细收口。
> - **C 调度 / Webhook（一期触发入口骨架已落地）**：新增内部触发 RPC `orchestration.triggerWorkflow` / `orchestration.triggerAutomation`：校验工作流 active / 自动化 active+enabled，落一条 `running` run 记录（工作流记 `triggerSource`，自动化把 `source` 写入 run result 负载），并派生一条 `proposed` 编排任务（`source=workflow/automation`）衔接既有审批闸门与 B2b 执行链路；触发动作写 `audit_log`。触发入口一期不进插件桥 write 白名单，与 B2a 内部通道同口径。**留白**：`triggerExpr` 的 cron / 表达式求值缺调度模型，未做定时 due 扫描与后台巡检 tick；入站 HTTP Webhook 监听端口依赖渠道凭据加密与通道层（D），暂不落地。
> - **D 凭据加密与收发**：host-core 凭据加密存储基建（密钥托管，渠道只存密文 / 引用），落地后再接 IM 消息收发。
>   - **已落地（D1 凭据加密基建接入编排渠道）**：复用既有 `SecretStore`（AES-256-GCM，机器密钥存 `data_dir/secrets/.machine-key`，GCM 认证、每写新鲜 nonce），不另建加密库。渠道 `credential_ref` 作为 SecretStore key ref，命名 `secret:channel:{channelId}:secret`；`create` 采集明文 `secret`（token / appSecret）后 `secrets.set` 落密文，配置项放 `configJson`；`update` 非空 `secret` 覆盖到稳定 ref，否则 `credentialRef` COALESCE 保留；`delete` 先取现有 ref、删行后 best-effort `secrets.delete`。新增宿主内部读取通道 `orchestration.getChannelSecret`（必填 `channelId`，ref 空或无记录回 `secret: null`），与 `getTaskSession` / `getSessionTask` 同口径，**不进插件桥白名单**。明文不落渠道表、不进 audit payload、列表 / 详情接口不回显。`orchestration::handle` 签名扩展接收 `secrets: &SecretStore`，RPC 接入点传 `&st.secrets`。测试覆盖创建落密文、读取往返、稳定 ref 轮换、删除释放凭据、无 secret 回 null。
>   - **留白（D2 真实收发，待单独授权）**：真实 IM 外呼客户端（飞书 webhook / API 等）属高风险外呼，一期不接网络；入站 HTTP Webhook 监听端口未建；渠道 run 的收发结果回写未接。首发飞书接入与授权方式需评审后另批。
> - **资产中心模型**：画像 / 情感 / 经验 / 反思 / 对标先定领域模型与建表方案，评审后再落表。**方案已出**：见 [asset-center-domain-model.md](./asset-center-domain-model.md)——五模块实体 / 字段 / 枚举 / 弱关联 / 复用关系与 A（数据层）/ B（桥接接线）/ C（自动沉淀钩子）分期口径。
>   - **阶段 A 数据层已落地（schema v37）**：新建 `crates/host-core/src/assets/`，五表 DDL（`asset_profiles` / `asset_affects` / `asset_experiences` / `asset_journals` / `asset_benchmarks`，`IF NOT EXISTS` + CHECK 枚举 / 强度区间 / 画像唯一键）；仓库层按模块提供 list / create / update / delete，枚举、长度、强度（情感 1–5）在 Rust 层守卫，跨实体弱关联不加 CASCADE FK。宿主内部 `assets.*` RPC 分发挂入 `rpc/mod.rs`，**阶段 A 不进插件桥白名单**；v36→v37 迁移带存在性备份，fresh 路径共用同一份 `assets::SCHEMA`。8 例仓库层回归测试覆盖五模块 roundtrip、枚举 / 强度校验、数组序列化回读、未知方法 1003。
>   - **阶段 B 只读桥已落地（五模块 list）**：`plugin-runtime.ts` 新增 `ASSET_READ_METHODS` 白名单（`assets.listProfiles / listAffects / listExperiences / listJournals / listBenchmarks`），`dispatchAssets` 闸门复用既有 `assets.read` 权限，白名单外方法 `UNSUPPORTED`；面板桥与子进程 broker 两条通路按 `assets.` 前缀分流（`assets.summary` 保留原独立通道），services 层 `assets.list` 透传 host-core `assets.*` RPC 不变。权限矩阵、API 方法表与双语说明同步登记；9 例资产桥单测 + 14 例编排桥单测绿。**写路径（create/update/delete）仍不进桥**。
>   - **阶段 B 宿主前端只读列表已落地（五模块）**：`packages/shared/src/types/assets.ts` 定义五记录类型与 `AssetRecords` 聚合（camelCase 对齐 Rust 序列化）；protocol 新增五条 `assetList*` 只读 invoke 通道；主进程 `ipc/asset-ipc.ts` 五个薄 handler 转发 host-core `assets.list*` RPC（projectPath 可选过滤），注册进 `register.ts`；`api.ts` 补五个只读方法。前端 `useAssetRecords` hook 经 `useHostCollection` 并行拉取五份列表；`AssetRecordsPanel` 按模块分派渲染卡片（标题 / 状态 Badge / 摘要正文 / 标签 / 元信息），空态走 `assets.noRecords`；`AssetCenterPage` 五 tab 由占位替换为只读面板，`PLACEHOLDER_ASSET_TABS` 清空。10 语言补 `noRecords` 文案；desktop tsc、shared protocol 测试、i18n 键契约 31 例绿。**写路径仍不进桥，前端无创建 / 编辑入口**。
>
> - **工作台中心页（豆包式网格，#71）已落地**：侧栏原「并排工作台 tab 切换器」替换为一级导航「工作台」入口（`page === "workbenches"`）；主区新增 `WorkbenchHubPage`——横幅 + 卡片网格，条目来自既有 `mergeWorkbenches`（内置普通工作台 + 插件贡献工作台），卡片展示字母图标、标题、简介、能力标签与「使用」；点卡片打开详情弹窗（预览图标、标题、来源插件、描述、标签、取消 / 立即使用），「立即使用」`setWorkbench(ref)` 持久化偏好并回到 `chat` 路由，主区按既有模型挂载对应表面。一级导航页路由优先于插件工作台挂载分支，避免在编排台内打开中心页被表面挂载抢走。契约补可选 `description`（shared `PluginWorkbenchMeta`、注册表 `WorkbenchEntry`、SDK `PluginWorkbenchContrib` 及 280 字校验、main 收集透传）与 `pluginName` 透传；演示插件与独立编排仓 manifest 同步补 localized `description`。编排工作台内部二级导航 / 分区骨架保留不变。折叠态图标轨 `SidebarRail` 同步补「工作台」一级入口，与展开侧栏同口径（再点返回 chat）。横幅右侧接入扁平软 3D 装饰插画（`src/assets/workbench/hub-banner.png`，640px 宽，去标题文字、左侧留白），窄屏隐藏。**留白**：详情弹窗的「分享 / 自定义」动作一期未实现；卡片预览缩略图、图标 token 到图形的映射后续补；工作台中心尚未做搜索 / 分组筛选；横幅插画仅浅色适配，dark 主题配色与 WebP 体积优化待补。
>
> - **中心页弹窗点击无响应修复（#72）**：`portalOverlay` 把弹窗挂到 `#trail-overlays`（`pointer-events:none`），既有弹窗靠 `.overlay` 类在直接子节点恢复 `auto`；中心页弹窗根节点用自绘类 `workbench-hub-backdrop`，漏了 `pointer-events:auto`，整层收不到指针事件，按钮与遮罩均点不动。修复：`.workbench-hub-backdrop` 补 `pointer-events:auto`，z-index 对齐 veil 的 40（移除误写的 1000）；对话框容器补 `onClick` 冒泡阻断；回归断言补遮罩 `auto`、z-index ≤40，并把 `WorkbenchHubPage.tsx` 纳入 overlay 挂载校验。
>
> - **插件工作台整壳接管（#74 / #75）**：按 DLC 形态，插件贡献的工作台激活并停留在自身主页（`page === "chat"`）时接管整套外壳——宿主侧栏 / 图标轨 / 普通顶栏 / 右侧 work panel 与其切换钮全部让位，主区占满全壳，由 DLC 视图自绘完整左栏 + 主区；仅保留一条极简宿主返回条（返回工作台中心页）。接管判定 `takeOver = 非默认工作台 && page === "chat"`；进入宿主一级页（中心 / 资产 / 扩展 / 知识库 / 应用）或切回普通工作台时恢复宿主外壳。演示插件视图按 EvoFlow 单栏形态重排：品牌区 + 「概览 / 编排 / 协同」分组导航（带 lucide 风内联图标）+ 底部账户区；账户区一期为本地内存占位，提供「本地登录 / GitHub 登录」两个入口与退出，真实凭据存储与 OAuth 往返待宿主认证桥落地。**留白**：DLC 内导航项尚未与宿主一级页（资产 / 知识库 / 应用）做深链打通；账户真实鉴权、会话分组列表未接入；接管态的 work panel、顶栏拖拽与浮动边框适配需在真实 Electron 运行时复核。

>   - **留白（阶段 B 写通路 / 阶段 C）**：资产写是否单列权限还是共用编排写、画像合并 / 对标阈值口径待评审；任务 / 轮次完成→候选经验、周期复盘→反思日志、评估运行→对标快照的自动沉淀钩子（阶段 C）。
> - **骨架补全（escalated 会签升级 + 后台巡检，schema v36 已落地）**：审批表新增 `escalation_level`（升级级别，0=原始审批人）与 `escalation_path`（JSON 转交链 `[{roleCode,at,note}]`）两列，v35→v36 迁移带存在性守卫与备份。新增 RPC `orchestration.escalateApproval`：仅 `pending` 可升级；原闸门归档为 `escalated`，按同一任务新建 `pending` 承接闸门，级别 +1、路径追加原节点；级别封顶 `MAX_ESCALATION_LEVEL=3`，超出 `INVALID_PARAMS`；升级动作写 `audit_log`（kind `orchestration_approval_escalated`）。`escalateApproval` 进插件桥 write 白名单（与 `decideApproval` 同口径，闸门 `orchestration.write`）。新增宿主内部巡检 RPC `orchestration.sweepApprovals`（不进桥白名单），main 调度器每个 30s tick 先调它关闭过期闸门，再派发 `approved` 任务；巡检失败 best-effort 上报，不阻断本轮派发。测试覆盖升级转交链与级别记录、封顶拒绝、非 pending 拒绝、sweep 关闭过期闸门。**留白**：多级会签的并行 / 投票表决、升级自动触发规则（超时自动升级、风险级别路由）、转交人通知，以及自动化 `triggerExpr` 的 cron 求值与 due 扫描，待调度模型批次落地。

## 9. 合规与许可

- Trail 与 EvoFlow 均为 **PolyForm Noncommercial 1.0.0**: 个人 / 研究 / 非商业可用，商用须书面授权。
- 从 EvoFlow 派生的概念、界面文案与代码: 保留原始版权与 NOTICE 归属；插件 README 与关于页标注来源与许可。
- 若 Trail 未来有商用计划，发布编排工作台前需确认两侧授权状态；不得在未授权情况下商用分发。

## 10. 风险与对策

| 风险 | 说明 | 对策 |
| --- | --- | --- |
| 宿主缺「顶级工作台」契约 | 现有插件只有视图 / 面板，没有工作台级入口与会话归属 | P0 先扩注册表与 ADR，再做插件内容；保持普通工作台路径不受影响 |
| 域模型膨胀 | 岗位 / 部门 / 审批 / IM 实体多，一次性落库风险高 | 按 P1 → P2 分批建表，每批带迁移与回滚；Renderer 不持持久化状态 |
| 高风险权限 | IM 发送、Webhook、远程访问、SSO 属敏感能力 | 最小授权、安装时可见、按渠道单独开关；凭据加密存 host-core，不下发插件 |
| 全量移植范围失控 | EvoFlow 71 个页面，功能面广 | 收进单个编排插件内按 P1→P3 分批验收；与 Trail 既有能力合并去重，不保留平行实现；商业化壳不照搬 |
| 双套会话漂移 | 编排会话若自建存储会违反架构红线 | 强制走 host-core 会话与 `sessionSources`，代码评审作为闸门 |
| GitHub 源可信度 | 以 GitHub 当 catalog / 包仓库存在被篡改或仓库失效风险 | 受信任源白名单；强制 digest / 签名校验；catalog 本地缓存；保留官方中心为默认兜底 |

## 11. 默认口径（可在后续评审中调整）

> 下列按最小可逆、供应链安全优先的原则先行定口径；每条都可在不破坏已落地契约的前提下回退或收窄。

1. **编排插件仓库与首发**：独立仓库 `CharonZou/trail-orchestration-workbench`（已建，**私有**，默认分支 `main`）。P0 阶段曾随基础包内置占位演示插件（`pi.workbench-demo`）跑通侧栏枚举与整页挂载，该插件已在 1.0.6 移入测试夹具；首个 Release `v0.1.0-demo` 已上传 `.piplug` 资产，下载后 SHA-256 / 尺寸与 `catalog.json` 条目核对一致。真实编排插件后续经市场下载，不在基础包内携带完整 EvoFlow 界面；仓库稳定后再评估转 public。
2. **IM 渠道首发顺序**：飞书优先，先跑通渠道抽象、会话绑定与消息收发；其余渠道排入 P2，不与首发同批。
3. **知识库与检索**：复用 Trail 现有知识库条目、记忆与检索能力，插件内不新建独立向量库或代码索引；编排岗位按既有挂载方式引用现有知识条目。
4. **对外命名与归属**：产品对外名用「智能体编排工作台」，不沿用 EvoFlow 品牌名；派生实现保留 EvoFlow 的版权 / NOTICE 归属标注（PolyForm Noncommercial 1.0.0），商用授权另行书面处理。
5. **catalog 源策略**：一期只走官方中心签发的 catalog；GitHub 仅作为 Release 包仓库与 catalog 镜像，包 `url` 为绝对 HTTPS 地址并校验 digest / 尺寸。暂不放开 GitHub 自托管 raw / Release 清单为可选源；后续若加，须先扩受信源白名单与签名校验。
6. **P0 验收口径**：先以内置占位插件验证枚举、挂载、切换、卸载回收；私有 Release 下载安装链路作为 P0 末段补充验证，不阻塞 P1 界面移植。
7. **面板桥只读通道范围**：复用 main 进程同一套权限名、字段裁剪与审计，不另设更窄的视图权限。隔离视图经面板桥可读：模型目录（`models.list`，既有）、资产摘要（`assets.summary`，既有）、当前会话存在性（`session.getActive`，既有），以及编排目录（`orchestration.listRoles / listDepartments / listTasks / listApprovals / listWorkflows / listWorkflowRuns / listAutomations / listAutomationRuns / listChannels / listChannelRuns`，`orchestration.read`，本轮放行）。编排写/决策方法不随只读通路开放；暂不向视图页开放会话列表、会话正文与消息记录；需要时再按 `session.read.own` 口径单独评估。
8. **版本节奏**：编排工作台插件先以 `0.1.x-demo` 预发线迭代（当前 `0.1.2-demo`），每个 demo 版本对应不可变 Release 资产与独立 catalog digest/尺寸；约 10 个 demo 版本、核心链路稳定后再切正式版（`1.0.0`，去掉 `-demo` 预发后缀）。同一版本号不得对应两个 digest；每次发版先升版本号再打包回填 catalog，不在旧版本号上覆盖资产。
