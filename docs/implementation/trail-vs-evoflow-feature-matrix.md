# Trail × EvoFlow 功能对照

> 依据：Trail `D:\Myproject\Trail-main` 当前代码（renderer 路由、`crates/host-core/src` 24 个域、`packages/agent-runtime`）；
> EvoFlow `D:\Myproject\EvoFlow-main`（`evopanel/src` 49 条路由、`backend/packages/harness/evoflow` 51 个包、`backend/app` 79 个 router）。
> 结论只描述**当前代码里存在的能力**，不含路线图。

## 0. 一句话定位

- **Trail**：单机优先的「AI 工作台」——项目 + 会话 + 插件 + 工作模式。核心资产是 pi 运行时、Rust host-core 的 24 个域、插件/模式体系。
- **EvoFlow**：企业级「AI 员工平台」——组织 + 部门 + 岗位 + 主动性 + IM 渠道 + 低代码应用。核心资产是 LangGraph 图 + 70 个中间件、138 张表、六渠道产品线。

两者重合在「会话 / 任务 / 知识 / 资产 / 自动化 / 应用」六个面上，但**深度和粒度不在一个量级**；各自的独占面几乎不重叠。

## 1. 顶层模块对照

| 模块 | Trail | EvoFlow | 差异判读 |
|---|---|---|---|
| 会话 / 工作台 | ✅ 完整（pi 循环、工具调用、审批、Todo/Plan、上下文用量、分支 fork） | ✅ 完整（React chat、流式投影 v4、right-stage、plan-dock、collab、goal） | Trail 强在本地执行与项目绑定；EvoFlow 强在流式协议、右侧舞台、目标闭环 |
| 项目 | ✅ 多项目、项目记忆/指令、git worktree 隔离、变更审阅 | ❌ 只有 workspace 概念 | **Trail 独有** |
| 任务中心 | ✅ 会话内 Todo/Plan、审批、TaskDock | ✅ 任务/子任务/依赖图/执行历史/产出回写 | EvoFlow 是「账本级」任务图，Trail 是「会话级」待办 |
| 工作流 | ⚠️ 编排域有 workflow 骨架（24 域之一） | ✅ 画布（@xyflow）+ 运行记录 | EvoFlow 完整，Trail 为骨架 |
| BOT / 部门 | ❌ 无 | ✅ proactive roster、员工、工作看板、部门 | **EvoFlow 独有** |
| 自动化 | ✅ scheduled 域 + 定时任务页（141 行，较薄） | ✅ cron/automation + 无人值守流水线（93KB runner） | EvoFlow 深得多：触发→装配上下文→执行→推送 |
| IM 渠道 | ⚠️ 编排域 channel 抽象（2 处引用，未接真实渠道） | ✅ 飞书/企微/微信/钉钉/Slack/Telegram 六渠道 | **EvoFlow 独有产品线** |
| 知识库 | ✅ chunk/embed/retrieval/FTS 索引与检索 | ✅ vault / owned wiki / chunker / LLM indexer / tree-sitter / LSP / 向量库 | 都有索引链，EvoFlow 多源解析与检索面更大 |
| 资产中心 | ✅ 技能/子代理/记忆/提示词等（v37 数据层） | ✅ 五类实体资产（记忆/过程/反思/技艺/画像）+ 反思→演进提案 | EvoFlow 多了「反思与自我进化」闭环 |
| 技能 / 子代理 | ✅ user_skills、user_subagents 域 + 运行时 | ✅ skills 市场 + 子代理配额 + detached poll | 都有，EvoFlow 多了市场与配额治理 |
| Agent 应用 | ✅ agent_apps 域 + 应用页（341 行） | ✅ 低代码应用引擎（app_engine/app_runner 76KB、revisions） | EvoFlow 是独立产品级引擎 |
| Agent / 角色 | ⚠️ 子代理 + 编排域 roles | ✅ 角色 UI、团队、agent-trace、专家中心 | EvoFlow 多「员工化」的组织语义 |
| 模型管理 | ✅ providers 域 + 多 provider + 视觉/语音 | ✅ models 页 + 套餐绑定（plans） | Trail 本地多 provider 直连；EvoFlow 有套餐/计费语义 |
| 工具 / MCP | ✅ tools + mcp_servers 域 + tool_budget | ✅ 三层工具 + 沙箱 + 审批四态 + intent profile | 都有；EvoFlow 多了预算/画像/审批重放 |
| 扩展 / 插件 | ✅ 插件市场、权限、视图、工作模式、整窗接管 | ⚠️ UI extensions（ui_extensions.rs + 扩展壳） | **Trail 的插件/模式体系更强** |
| 账户 / 授权 | ⚠️ 本地/账号登录页（内存占位） | ✅ 主体/身份/多租户/license 发行码/premium | **EvoFlow 独有企业授权体系** |
| 邮件 / 专家 / 分享 | ❌ 无 | ✅ mail、expert、share/:id、移动端 me | **EvoFlow 独有** |
| 可观测 / 运维 | ⚠️ 日志/用量/Token 统计 | ✅ observability、agent-trace、eval、system-logs、bench | **EvoFlow 独有体系化观测** |
| 语音 | ✅ Live Voice（76 处引用） | ✅ 语音唤醒 + 悬浮层 + CUA 可视化 | 都有，形态不同 |
| 内嵌浏览器 / 文件管理 | ✅ pi.browser、pi.file-manager 插件 | ✅ browser_embed.rs(155KB) + CDP 控制 | 都有；EvoFlow 的 CDP 控制更深 |
| 界面形态 | ✅ 工作模式中心 + 整窗接管 + 可退出/停用 | ✅ EvoPanel 三层 UI（vanilla 页 + React chat + v4） | Trail 是「模式」抽象；EvoFlow 是历史叠加的三层 |

图例：✅ 完整实现　⚠️ 有骨架/部分　❌ 无

## 2. Trail 独有

1. **项目即上下文边界**：项目记忆、项目指令、项目级外观、git worktree 隔离（206 处引用）、变更审阅卡。
2. **工作模式 / 整窗接管**：插件可贡献完整界面并接管整个窗口，可退出、可停用、可右键删除。
3. **插件体系**：`plugin.json` 契约、权限声明、视图宿主、egress 策略、市场与自动更新。
4. **本地多 provider 直连**：providers 域 + 每会话模型选择，无套餐/计费中间层。
5. **pi 原生工具循环**：`pi-agent-core` 的工具体系、hook、steer/followUp 队列、并行工具执行。
6. **桌面集成**：托盘、通知、快捷键注册表、窗口控制、更新器。

## 3. EvoFlow 独有

1. **组织模型**：org / department / group / principal / ACL / person_state（情绪、关系、承诺）。
2. **主动性引擎**：proactive 43 文件，心跳巡游 → 决策 → 产出 → 审批 → 记账。
3. **六渠道 IM**：入站合并去抖、多媒体落库、流式回推、推送日志。
4. **低代码应用引擎**：应用 = 可执行多步工作流，含 revision 与 run 记录。
5. **反思与演进**：reflection → evolution proposals → 采纳，形成自我进化闭环。
6. **体系化观测**：agent-trace、eval、observability、bench、system-logs。
7. **企业授权**：license 发行码、premium 依赖、多租户。
8. **知识多源解析**：tree-sitter / LSP / vault / owned wiki。
9. **周边产品面**：邮件、专家中心、分享页、移动端。

## 4. 同名不同实现（移植时最容易踩的四处）

| 名字 | Trail 的实现 | EvoFlow 的实现 | 移植含义 |
|---|---|---|---|
| 会话投影 | host-core sessions + transcripts 直读 | v4 协议：快照 + seq + afterSeq 续传 | 想对齐 UI 必须先有这套投影协议，否则流式/断线重连对不上 |
| 工具审批 | 会话内 PermissionCard / PlanApprovalBar | 四态（拦截/放行/重放/续跑）+ 审计三表 | Trail 是交互级，EvoFlow 是账本级 |
| 记忆 | 会话转录 + 项目记忆 + assets 记忆条目 | 四套分离：会话内 / 资产化 / 知识库 / 心智图 | 不能一一映射，需要先定语义 |
| 任务 | 会话待办 + 审批 | 任务/子任务/依赖/执行历史/产出 | 数据结构不同，UI 不能直接复用 |

## 5. 对「整站变成 EvoFlow」的含义

1. **必须新建**：组织/部门/岗位、proactive 引擎、六渠道、低代码引擎、license、observability —— 这些在 Trail 里没有对应域。
2. **必须转译**：会话投影协议、审批四态、上下文工程参数、Goal 判官、子代理配额。
3. **可以直接复用**：Trail 的项目、worktree、插件/模式、providers、桌面集成 —— EvoFlow 没有等价物。
4. **不要搬**：vanilla `pages/*.js`、Tauri 三层 UI、175KB 单文件渠道实现、138 张表的企业模型。

也就是说：**「前端页面一模一样」可以做到；「功能一模一样」意味着在 Trail 里重建 8 个它没有的域**，这是产品级工作量，不是移植工作量。
