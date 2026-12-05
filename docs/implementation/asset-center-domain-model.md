# 资产中心五模块领域模型与建表方案（#65）

> 状态：**阶段 A 数据层已落库（schema v37），阶段 B 只读桥与宿主前端只读列表已落地**。五表 DDL、仓库层 CRUD 校验、宿主内部 `assets.*` RPC 分发、插件只读 list 桥与前端只读面板均已落地；阶段 C（自动沉淀钩子）待评审后分批落地。
> 对应前端八模块：`overview`（总览，既有汇总）、`profile`（画像）、`affect`（情感）、`memory`（记忆，既有 project_memory）、`experience`（经验）、`journal`（反思）、`manage`（管理，既有技能 / 子代理）、`benchmark`（对标）。占位待建的是 `profile / affect / experience / journal / benchmark` 五块。

## 1. 现状与边界

- **既有记忆**：`project_memory` 存于宿主 `kv` 命名空间，条目结构 `{ id, title, content }`，按项目路径归属；面向"事实 / 速记"，无类型分级、无情感与经验沉淀语义。
- **既有管理**：技能 / 子代理继续走既有全局与项目文件目录（`~/.agents/skills`、`~/.agents/subagents`、项目 `.agents/`），本期不入库、不重建。
- **宿主写者约束**：SQLite 由 host-core 独占写入；资产模块不直连数据库，统一经 `orchestration.*` / 资产类 RPC 表面访问。
- **对照参考**：参考实现把资产按 entity 分 vault、以 Markdown 文件树作为 SoT（画像 / 心境 / 技艺 / 反思分文件）。Trail 选结构化表而非文件树，原因：需要列表、筛选、统计与桥接只读；文件树仅保留给技能 / 子代理这类既有能力包。

## 2. 五模块领域模型

### 2.1 画像 `profile`

主体静态档案：基本信息、偏好、沟通与工作习惯、职责定位。区分作用域与主体。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | UUID |
| `scope` | TEXT | `global` / `project` |
| `project_path` | TEXT | `scope=project` 时归属项目；`global` 为空串 |
| `subject_type` | TEXT | `user` / `role`（岗位画像复用编排角色编码） |
| `subject_code` | TEXT | `user` 为 `default`；`role` 为角色编码 |
| `title` | TEXT | 档案标题 |
| `basic_json` | JSON | 基本信息：称呼、语言、时区 / 城市、职业 / 角色 |
| `preference_json` | JSON | 偏好与爱好、回复风格、回避话题 |
| `habit_json` | JSON | 沟通与工作习惯：结论先行、先诊断再改、常用工具栈 |
| `summary` | TEXT | 摘要（注入 / 总览用，可由上述字段派生） |
| `created_at` / `updated_at` | INTEGER | 毫秒时间戳 |

唯一约束：`(scope, project_path, subject_type, subject_code)`。

### 2.2 情感 `affect`

心境 / 情绪基调记录，按时序落条目；最新快照由查询取最新一条，不另存冗余快照表。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | UUID |
| `scope` | TEXT | `global` / `project` |
| `project_path` | TEXT | 归属项目路径 |
| `subject_type` | TEXT | `user` / `role` |
| `subject_code` | TEXT | 主体编码 |
| `valence` | TEXT | `positive` / `neutral` / `negative`（情绪效价） |
| `intensity` | INTEGER | 强度 1–5，缺省 3 |
| `note` | TEXT | 心境备注 / 触发情境 |
| `source_session_id` | TEXT | 来源会话，可空 |
| `recorded_at` | INTEGER | 记录时间戳 |

### 2.3 经验 `experience`（对应参考实现的 craft / 技艺）

从任务 / 会话沉淀的可复用经验条目：标题、正文、来源、标签、复用次数与状态。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | UUID |
| `project_path` | TEXT | 归属项目路径 |
| `title` | TEXT | 经验标题 |
| `body` | TEXT | 经验正文（判据、做法、边界） |
| `source_task_id` | TEXT | 来源编排任务，弱关联 `orchestration_tasks.id`，无 CASCADE |
| `source_session_id` | TEXT | 来源会话，可空 |
| `tags_json` | JSON | 标签数组 |
| `reuse_count` | INTEGER | 被引用 / 复用次数，缺省 0 |
| `status` | TEXT | `active` / `archived` |
| `created_at` / `updated_at` | INTEGER | 时间戳 |

### 2.4 反思 `journal`（对应 reflection）

周期性复盘条目：周期区间、结论、改进项、关联经验。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | UUID |
| `project_path` | TEXT | 归属项目路径 |
| `period_start` | INTEGER | 复盘周期起点 |
| `period_end` | INTEGER | 复盘周期终点 |
| `summary` | TEXT | 复盘结论 |
| `improvements_json` | JSON | 改进项数组 `[{item, owner, dueAt, status}]` |
| `related_experience_ids_json` | JSON | 关联经验条目 id 数组（弱关联） |
| `created_at` | INTEGER | 时间戳 |

### 2.5 对标 `benchmark`

评估指标快照：质量 / 性能 / 安全 / 业务四类模块，指标项、分值 / 状态、明细、测量时间与来源运行。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | UUID |
| `project_path` | TEXT | 归属项目路径 |
| `module` | TEXT | `quality` / `performance` / `security` / `business` |
| `metric_key` | TEXT | 指标键（如 `task_success_rate`、`avg_turn_latency`） |
| `metric_label` | TEXT | 指标展示名 |
| `score` | REAL | 分值，可空（布尔型指标用状态表达） |
| `status` | TEXT | `pass` / `warn` / `fail` |
| `detail_json` | JSON | 明细样本、阈值、样本量等 |
| `source_run_id` | TEXT | 来源工作流 / 自动化运行，弱关联，无 CASCADE |
| `measured_at` | INTEGER | 测量时间戳 |

## 3. 存储选型与复用关系

- **结构化表**用于五模块：便于列表、筛选、计数、趋势快照与桥接只读；与既有 `project_memory`（事实速记）、技能 / 子代理（能力包文件目录）互补，不互相吞并。
- **弱关联**：经验 / 对标条目引用任务、会话、运行记录，只存 id 不建外键约束；被引用实体删除后条目保留为历史，按既有编排域口径显式回收。
- **作用域归属**：`global` 档案跨项目复用；`project` 条目随项目路径隔离。项目迁移 /  relocating 时随既有资产一并搬迁（接入既有 data relocation 口径）。
- **不重复造记忆层**：情感、经验、反思不做本地向量检索；一期按时间 / 标签列表读取，向量召回后续随知识库批次评估。

## 4. schema 落地（v37，阶段 A 已执行）

- 新增五张表，DDL 写入独立资产域 schema 文件 `crates/host-core/src/assets/schema.sql`，fresh 路径与迁移路径共用 `assets::SCHEMA`，语句全部 `IF NOT EXISTS`。
- `SCHEMA_VERSION` 36 → 37；`migrate_v36_to_v37`：备份 → 事务执行 DDL → 写 `user_version` → 提交；已配 fresh 建表、一次性升级、版本拒绝三类测试。
- 字段长度 / 枚举守卫在 Rust 仓库层校验，DB CHECK 仅兜底；跨实体弱关联不加 CASCADE FK。
- 命名空间与表名前缀 `asset_`（见 §2），与 `orchestration_` 编排域表区分。

## 5. 分期落地口径

### 阶段 A · 数据层（已落地）
- 五表 DDL + v37 迁移；仓库层 CRUD、入参校验（必填、枚举、长度、唯一约束）；8 例仓库层回归测试。
- 本阶段不开放插件桥，不接前端表单。

### 阶段 B · 桥接与接线
- **只读 list 桥已落地**：五模块 list 方法经面板桥 / broker 放行，闸门复用 `assets.read`；白名单外方法拒绝，services 层透传 host-core `assets.*` RPC。
- **宿主前端只读列表已落地**：shared 五记录类型 + 聚合类型；五条 `assetList*` IPC 通道与主进程薄 handler；`useAssetRecords` hook 并行拉取，`AssetRecordsPanel` 按模块渲染只读卡片，空态 `assets.noRecords`；五 tab 由占位替换为只读面板。
- **留白**：资产写通路（create / update / delete）是否单列权限待评审；演示工作台按需接入。

### 阶段 C · 自动沉淀钩子
- 任务 / 轮次完成 → 生成候选经验条目（人工确认后归档）；周期复盘 → 生成 journal；评估运行 → 落 benchmark 快照。
- 钩子接入既有 turn  settle 与调度器，best-effort，不阻断主流程。

## 6. 留白与待拍板

- **情感打分 / 情绪识别**：由模型 turn 产出效价与强度，本地不做 NLP 模型；一期允许人工填写。
- **对标基线与阈值**：指标达标线、样本量门槛、趋势对比口径待定，先存原始快照。
- **跨项目聚合**：global 画像与项目条目的合并 / 覆盖规则待阶段 B 明确。
- **写权限拆分**：资产写是否与编排写共用 `orchestration.write`，还是单列资产写权限，待权限矩阵评审。
- **会话分组 / 一期共享默认会话**口径仍与编排工作台一并待最终确认。

## 7. 验收口径（阶段 A 完成标准）

- fresh 库与 v36 升级库均落到 v37，五表存在且既有数据保留；迁移可重入不报错。
- 仓库层覆盖：必填缺失、枚举非法、超长文本、重复唯一键、删除不存在实体 NOT_FOUND。
- host-core 编排 / 资产域测试与 fmt / clippy 干净；不新增既有基线之外的失败。
