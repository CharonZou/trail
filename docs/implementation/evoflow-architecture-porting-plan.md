# EvoFlow 架构移植对照基线（#77）

> 状态：**调研与映射阶段**。本文是把 EvoFlow 的 Python AI 架构按域移植进 Trail 的基线方案，尚未开始逐域代码移植。
> 参考源码：`D:\Myproject\EvoFlow-main\backend`；架构依据 `backend/ARCHITECTURE.md`、`backend/packages/harness/evoflow/runtime/ports.py`、根目录 `LICENSE` / `NOTICE`。
> 对照宿主：Trail `crates/host-core`（Rust，持久化与领域）、`packages/agent-runtime`（Node sidecar，执行循环）、`apps/desktop`（Renderer）、`packages/plugin-sdk`（插件桥）。

## 1. 目标与边界

### 1.1 要做什么

不是把 EvoFlow 的 Python 进程整体打包进 Trail，也不是只挂一个 UI 壳。目标是**按领域把 EvoFlow 的 AI 架构（领域模型、状态机、算法、提示词、编排语义）复刻到 Trail 既有运行时分层里**，让 Trail 在能力表面上逐步对齐 EvoFlow：记忆/人格内核、上下文压缩、子代理、技能、知识检索、任务编排、主动值班、工作流、自动化、渠道推送、反思与评测。

### 1.2 不做什么

- 不引入 LangGraph / LangChain 运行时；EvoFlow 的图与节点语义由 Trail 现有执行循环 + 编排调度承载。
- 不保留独立 Python 后端进程、端口或 FastAPI/SSE 服务；应用层适配映射到 Trail 既有 RPC / IPC / 事件通道。
- 不沿用 `EvoFlow` / `EvoPanel` / `EvovexAI` 品牌名与 Logo（见 §8）。
- 桌面模型不移植 EvoFlow 的 Web UI 认证（JWT/OIDC）静态服务层。

### 1.3 关键判断

EvoFlow 后端分两层：

```
Application layer  backend/app            （HTTP/SSE、渠道、编排粘合）
        │  imports evoflow.*（单向）
        ▼
Core (kernel)      packages/harness/evoflow（agents / tools / knowledge / memory / proactive …）
        │  禁止 import app.*（规则 R1）；需要应用能力时走 runtime/ports 端口，启动期注册适配器
```

这与 Trail 的冻结架构同构：核心领域逻辑不直接依赖宿主内部实现，跨层只走受控接口。移植时沿用这条边界——**先复刻核心域纯逻辑，再把端口适配到 Trail 宿主服务**。

## 2. 分层映射

| EvoFlow 层 | 职责 | Trail 落点 | 跨层接口 |
| --- | --- | --- | --- |
| Core `evoflow/` 领域 | 领域模型、状态机、算法、提示词 | `crates/host-core/src/<域>`（持久化/领域/仓库）+ `packages/agent-runtime`（执行/编排纯逻辑） | host-core RPC、agent-runtime host-client |
| Core `runtime/ports` | 核心→应用的唯一桥（事件广播、渠道注册、流式注入、审批暂停、快照、语音、诊断） | 宿主服务接口 + 插件桥白名单；适配器在宿主启动/装配期注册 | IPC `invoke` / `on`、plugin-runtime 桥白名单 |
| Application `backend/app` | 进程入口、HTTP 路由、SSE/WS、渠道集成 | Electron Main 薄编排层 + host-core RPC；Renderer 经既有通道收流 | preload IPC、renderer store |
| Persistence `persistence/` | SQLite schema + 仓库（唯一 DB 所有者） | `crates/host-core/src/db` + 各域 Rust 仓库；SQLite 由 host-core 独占写入 | 不向 Renderer / 插件开放直连 |

### 2.1 冻结架构约束（沿用 Trail AGENTS.md）

- Renderer 不得直连 SQLite，不得依赖 Electron Main 内部实现。
- SQLite 仅归 host-core；Agent 执行不得移入 Renderer；Electron Main 保持薄编排。
- `packages/shared` 不依赖桌面实现代码；插件权限与沙箱边界不得绕过。
- 新增跨包公共接口、数据所有权模型或安全边界需要 ADR。

## 3. 运行时 / 语言映射

| EvoFlow（Python）概念 | Trail 落点 | 说明 |
| --- | --- | --- |
| LangGraph 图 / 节点 / 边 | agent-runtime 运行循环 + host-core `orchestration` 调度 | 不搬图引擎；任务-会话线性调度与子代理委派为现有路径，DAG 编排按批次 3 评估是否补 |
| FastAPI Gateway 路由 | host-core RPC + Electron Main IPC 分发 | 无独立 HTTP 服务 |
| SSE broadcaster / 流式注入 | 既有 transcript 流 + IPC 事件；`ports.events.broadcaster` 语义映射到事件推送端口 | 离线/无订阅时安全 no-op，与 EvoFlow 端口降级语义一致 |
| Python 领域模型 / dataclass | Rust struct + SQLite 表迁移 + 仓库 CRUD | 表结构变更必须带迁移、schema 版本升级、升级兼容与测试 |
| Python 工具 / 内置工具 | host-core `tools` + agent-runtime 工具执行策略 / schema | 工具目录、宿主文件/终端工具、审批与恢复对齐 |
| 技能包（skills 加载/安装/注入） | host-core `user_skills` + agent-runtime `plugin-skills` | 包同步与提示词注入 |
| 子代理注册 / 执行 / 内置 | host-core `user_subagents` + agent-runtime `subagent` | 定义、上下文、回退、模型绑定、委派链 |
| 模型工厂 / 厂商 payload | agent-runtime provider 适配 + host-core `providers` | 绑定、重试、证书、CA、传输恢复 |
| 独立后台心跳 / 长驻进程 | host-core `background_tasks` / `scheduled` + agent-runtime `scheduled-tools` | 不另起 Python 进程；长驻资源须有 owner 与清理路径 |
| IM 渠道服务 / 推送绑定 | host-core `orchestration/channels` + 凭据加密存储 | 飞书已有骨架；企微/钉钉/微信/流桥按批次 5 补 |
| TTS / ASR | `packages/voice-runtime` + agent-runtime `speech` | 部分已有 |

## 4. 域对照表

现状列只依据已核对的目录与文件；标注「骨架」表示表/模块已建、实质算法与状态机待补；「缺口」表示 Trail 侧尚无对应落点。

### 4.1 执行与会话

| EvoFlow 域 | 职责 | Trail 落点 | 现状 |
| --- | --- | --- | --- |
| `agents` | 主代理、目标图、中间件、任务态、记忆插件、审批暂停/恢复 | agent-runtime `runtime` / `context` / `transcript`；host-core `orchestration` | 运行循环、上下文预算/压缩、transcript、任务回写已有；目标图、中间件链、审批暂停注册表待对齐 |
| `session_execution` | 会话运行生命周期、取消、镜像 | agent-runtime `native-pi-session` / `transcript`；host-core `sessions` | 会话租约、取消、transcript 持久化已有；运行快照/结束递延语义待核对 |
| `context` | 上下文压缩、缓存、令牌估算、工具历史聚合 | agent-runtime `context-budget` / `compaction-*` / `transcript-compat` | 预算、压缩请求/摘要/尾段、历史聚合已有；LRU、文件读缓存、工具结果摘要器待补 |
| `tools` | 工具目录、内置、宿主文件/终端工具 | host-core `tools`；agent-runtime `tool-execution-policy` / `tool-schema` | grep/shell/进程树/图片尺寸、执行策略与恢复已有 |
| `skills` | 技能加载、安装、注入 | host-core `user_skills`；agent-runtime `plugin-skills` | 包同步、技能注入已有 |
| `subagents` | 子代理注册、执行、内置 | host-core `user_subagents`；agent-runtime `subagent` | 定义/上下文/回退/模型绑定/委派链已有 |
| `models` | 聊天模型工厂、厂商 payload、补丁 provider | agent-runtime provider 适配；host-core `providers` | 绑定、厂商适配、证书/重试/CA 已有 |
| `mcp` | MCP 接入 | host-core `mcp_servers`；agent-runtime `mcp-tool-selection` | 已有 |

### 4.2 记忆、知识与资产

| EvoFlow 域 | 职责 | Trail 落点 | 现状 |
| --- | --- | --- | --- |
| `memory` | 记忆门面、固化、片段、KG 抽取、命名空间、召回快照 | host-core `assets`（profile/affect/experience/journal）+ `knowledge` | 五模块表骨架已建；固化/抽取/召回/命名空间/快照算法待移植；记忆插件（honcho/mem0/holographic/byterover/supermemory/openviking/retaindb 等）未接 |
| `assets` | 实体资产库（记忆/过程/反思/手艺）、内置 agent soul 与提示词 | host-core `assets` | 表骨架；内置人格 soul、提示词资产、注入分层待移植 |
| `knowledge` | KB vault、自有 wiki、索引、嵌入 | host-core `knowledge` | 文档/chunk/embed/extract/retrieval 骨架已有；索引与检索质量待对齐 |
| `reflection` | 反思日志、收尾复盘 | host-core `assets/journal` | 表骨架；周期复盘钩子待移植 |
| `eval` | 评测中心、对标快照、基线 | host-core `assets/benchmark` | 表骨架；评测运行、快照、基线阈值与样本量待移植 |
| `plans` | 目标、计划、审批、产物、历史 | host-core `plans` | 计划/执行/审批/历史已有 |

### 4.3 编排、主动化与渠道

| EvoFlow 域 | 职责 | Trail 落点 | 现状 |
| --- | --- | --- | --- |
| `collab` | 任务编排台账、工作流、子任务流 | host-core `orchestration`（tasks/workflow/roles/departments/links） | CRUD/状态机/审批/工作流/部门/角色已有；子任务流式台账待对齐 |
| `proactive` | 心跳 runner、主动引擎、值班周期、职责部门、KPI、推送绑定、IM 通知 | host-core `orchestration/automation` + `background_tasks` + `scheduled` | 自动化规则/调度骨架在；心跳值班、职责周期、KPI 检查、推送绑定与渠道通知待移植 |
| `scheduler` | 本地工具调度（预取、编辑后 lint、搜索跟进） | agent-runtime `scheduled-tools`；host-core `scheduled` / `background_tasks` | 定时工具与后台任务骨架在 |
| `automation` | 自动化运行时、模式规则 | host-core `orchestration/automation` | 骨架；运行时与外层规则待对齐 |
| `channels`（app） | IM 渠道服务、推送路由、凭据注册/保存 | host-core `orchestration/channels` + 凭据加密 | 渠道抽象/飞书骨架在；企微/钉钉/微信/流桥、凭据加密与消息收发待补 |
| `a2a` | 代理间会面协议（卡片、编排器、适配器） | 缺口 | 待评估是否纳入；一期不做 |

### 4.4 基础设施与治理

| EvoFlow 域 | 职责 | Trail 落点 | 现状 |
| --- | --- | --- | --- |
| `persistence` | SQLite schema + 仓库（唯一 DB 所有者） | host-core `db` + 各域 Rust 仓库 | 会话/工具/计划/知识/资产/编排表与迁移已有 |
| `config` | 类型化配置（yaml/env）按特性 | host-core config / settings | 部分；按域补类型化配置 |
| `authz` | 授权、主体、工作区可见性 | host-core 插件权限 + 会话归属 | 部分；工作区可见性模型待补 |
| `guardrails` | 护栏、执行安全 | agent-runtime 工具策略可承载 | 缺口；批次 5 评估 |
| `observability` | trace 存储、延迟、思考上下文、查询 | host-core `transcripts`；待建观测层 | 部分；trace 存储/查询待补 |
| `community` | 三方集成（搜索、firecrawl、媒体生成） | agent-runtime `hosted-search` / `image-generation` | 部分 |
| `speech` | TTS / ASR | `packages/voice-runtime`；agent-runtime `speech` | 部分 |
| `webui` | Web UI 认证（JWT/OIDC）、静态服务 | 不移植 | 桌面自有窗口模型，无 Web 认证 |
| `plugins` / `capability` / `code_index` / `exploration` / `exploration_graph` / `stage` / `artifacts` / `items` / `uploads` / `sandbox` / `debug` / `cli` / `organizations` / `external_agents` / `execution_security` / `cancellation` | 扩展点、能力声明、代码索引、探索图谱、阶段、产物、上传、沙箱、诊断、组织、外部代理等 | 按需在对应批次评估 | 多数为缺口或部分；不在首批复刻 |

## 5. 移植原则

1. **先模型后算法再适配**：每个域先对齐数据模型与状态机（含迁移与兼容），再移植算法/提示词，最后把 EvoFlow 端口适配到 Trail 宿主服务。
2. **核心域保持可独立测试**：复刻出的领域纯逻辑不直接依赖宿主内部；跨层只走受控接口，对应 EvoFlow R1 规则。
3. **行为保持优先**：不删除既有能力、不改默认值、不改持久化语义、不破坏既有 IPC / SDK 契约；确需破坏性变更须记录原因、影响面与迁移路径。
4. **小而内聚**：一次只做一个域的一个内聚目的；避免顺手清理、跨域依赖升级与大重构。
5. **测试随实现**：按 §12 测试分级，纯计算走单测，公共边界走契约测试，跨模块走集成测试；UI 交互走组件/交互测试。
6. **提示词与资产单独留痕**：移植自 EvoFlow 的提示词、soul、技能文本在文件头或归属清单中标注来源与许可。

### 5.1 整站接管（shell 工作模式）的进入与退出契约

整站接管必须始终带一条可用的回退路径；这是 DLC 语义成立的前提，不是可选项。#83 起，编排模式改走**同 renderer 原生挂载**，不再以 `WebContentsView` 嵌套另一个项目。

- **进入**：工作模式中心页选「编排模式」→ `setWorkbench(<pluginId>/<workbenchId>)` + `setPage("chat")` → `AppShell` 同时检查 `shellTakeOver` 与 `isNativeWorkbench()` → 渲染 `OrchestrationSurface`。普通插件工作台仍走原有托管链路。
- **真实前端**：EvoFlow `evopanel/src/embed-orchestration.js` 复用产品自己的 `#app` 骨架、`initShellAside()`、路由与 `pages/*`，通过 `vite.embed.config.mjs` 产出单文件 ESM + CSS；不是重新仿画页面。
- **同进程挂载**：Trail 以 `fetch` 读取产物，经 Blob URL `import()` 后挂进 `OrchestrationSurface` 的 shadow root。它与 Trail 同进程、同 DOM 树，bundle 自带独立 React root；不创建 `WebContentsView`、iframe 或第二套应用进程。
- **路由隔离**：宿主必须在 bundle 求值前设置 `__EVOFLOW_EMBED__=true` 与 `__EVOFLOW_EMBED_INITIAL__="/chat"`。EvoFlow router 在该模式下仅写内存路径，不写 `window.location.hash`；因此侧栏切页不会污染 Trail 地址，也不会在重新进入时误读 Trail hash。
- **样式与资源**：`:root` 设计令牌映射到 `:host`，宿主隐藏自身浮动顶栏并让表面覆盖整个窗口客户区。CSS 中 `/images/*`、`/icons/*` 等根绝对 URL 以及后续路由动态插入的 `<img>` 均重写到 bundle origin。
- **数据面**：bundle 的 `__EVOFLOW_GATEWAY_BASE__` 指向嵌入资源服务，后者转发 `/api/*`、`/health/*`。开发验证时上游为 `127.0.0.1:1521`；Trail 原生后端尚未接齐，所以任务、工作流等数据列表会出现加载失败或骨架态，这不计为后端移植完成。
- **退出**：页面右下角「退出编排模式」→ 清理遗留 hash、`setWorkbench("normal")`、`setPage("chat")`；effect cleanup 断开 MutationObserver、移除侧栏监听、卸载 bundle，并恢复宿主进入前的 gateway/embed 全局值。
- **卸载**：插件随安装包分发（bundled），ADR 0241 下不可真正卸载；中心页卡片右键「删除模式」对 bundled 模式执行**停用**（`pluginDisable`），插件随即从工作模式列表移除，若它正是当前模式则回退 `normal`，之后可在「扩展」页重新启用 —— 这构成可装/可停用的闭环。要做到"删磁盘 + 可重装"，需改为复制到用户数据目录的插件源，属未落地项。
- **删除入口的判定**：`workbenchRemoval()`（`src/features/workbench/workbench-registry.ts`）对用户安装的插件返回 `uninstall`、对 bundled/build 插件返回 `disable`、对内置普通模式返回 `null`；右键菜单与详情弹窗均按该结果取文案与动作。
- **尚未生产化**：当前 7409 资源服务与 embed build 是本机开发适配层，产物约 64.5 MB；纳入 Electron main 生命周期、随插件分发、压缩/缓存与后端 API 原生实现仍是后续工作。

## 6. 批次路线（对齐 `0.1.2-demo` → 1.0.0）

> 版本节奏沿用既定口径：`0.1.2-demo` 起约 10 个版本后转正式版；编排执行对接 agent-runtime、审批闸门接真实流程、工作流/自动化调度与 Webhook、IM 凭据加密与消息收发属后续需授权边界的功能。

- **批次 0（当前 demo）**：可插拔工作台壳 + 编排域只读骨架；账户本地/GitHub 登录为内存占位。
- **批次 1 执行层对齐**：会话执行生命周期、上下文压缩与缓存、子代理委派、工具审批与恢复，对齐 EvoFlow `agents` / `session_execution` / `context` / `subagents` / `tools`。
- **批次 2 记忆与知识**：记忆固化/抽取/召回/命名空间、知识索引与嵌入检索接实；评估记忆后端选型。
- **批次 3 编排主动化**：collab 台账/工作流/子任务流；proactive 心跳值班、职责周期、KPI 检查、推送绑定；评估 DAG 编排是否在现有线性调度上扩展。
- **批次 4 资产与反思评测**：profile/affect/experience/journal/benchmark 真实沉淀钩子（任务/轮次完成→候选经验，周期复盘→journal，评估运行→快照）。
- **批次 5 渠道与治理**：IM 渠道补齐、凭据加密与收发；authz 工作区可见性、guardrails、observability trace。
- **批次 6 高级与按需**：a2a、社区三方集成、代码索引、探索图谱等，按真实需求再立项。

## 7. 未决决策（需拍板后再进入对应批次）

1. **记忆后端选型**：自建 SQLite 记忆，还是对接 honcho / mem0 / holographic 等外部记忆服务；命名空间与召回快照的落地形态。
2. **长驻心跳承载**：proactive 心跳/值班全走 host-core 后台任务与定时调度，还是需要独立后台进程；资源 owner 与清理路径如何定义。
3. **编排图模型**：复刻 LangGraph 式 DAG 节点执行，还是沿用现有任务-会话线性调度 + 子代理委派。
4. **渠道首发顺序**：飞书骨架之后，企微 / 钉钉 / 微信 / 企业微信流桥的落地顺序与凭据加密口径。
5. **资产写权限口径**：资产写通路单列权限还是共用 `orchestration.write`；global/project 画像合并/覆盖规则、对标基线阈值与样本量。
6. **失败重试上限与退避**：渠道推送、子代理、模型调用的重试策略。

## 8. 合规与归属

依据 EvoFlow 根目录 `LICENSE` 与 `NOTICE`：

- **主许可**：PolyForm Noncommercial License 1.0.0；Copyright (c) 2026 景银泰 (EvovexAI). All rights reserved. Trail 派生/复刻部分同样限定非商用，商用授权须取得作者书面许可（NOTICE 所列商用渠道为 cloud@evovexai.com，落地前与作者再确认）。
- **品牌隔离**：`EvoFlow`、`EvoPanel`、`EvovexAI` 名称及对应 Logo 为版权方品牌，需单独许可；Trail 不得沿用其名称、标识与宣传素材。
- **传递性义务**：
  - 移植自 DeerFlow（MIT）的片段，须保留 Bytedance / DeerFlow 版权与 MIT 许可声明。
  - 移植自 ZCode（Apache-2.0）的片段，须保留 Z.AI 版权、Apache-2.0 许可文本与许可清单；不得使用 Z.AI / ZCode 商标。
  - 技能、图标、上游库各自的许可随文件保留；第三方专有素材（如 Anthropic 品牌技能）不得入仓。
- **落地动作**：在 Trail 仓内增设 `THIRD_PARTY_NOTICES`（或 NOTICE）归属清单，逐域登记来源路径、上游许可与修改说明；凡复制或实质改写的 EvoFlow 文件头标注来源与许可。

## 9. 调研依据

- 分层规则与域表：`EvoFlow-main/backend/ARCHITECTURE.md`
- 核心→应用端口：`EvoFlow-main/backend/packages/harness/evoflow/runtime/ports.py`
- 域目录计数与文件清单：`backend/packages/harness/evoflow/<域>/`（agents / context / memory / skills / tools / subagents / knowledge / assets / proactive / scheduler / orchestration 对应 Trail `crates/host-core/src`）
- 归属与许可：`EvoFlow-main/LICENSE`、`EvoFlow-main/NOTICE`
- Trail 现有落点：`crates/host-core/src/{orchestration,assets,knowledge,plans,user_subagents,user_skills,sessions,tools,mcp_servers,providers,background_tasks,scheduled}`、`packages/agent-runtime/src`
