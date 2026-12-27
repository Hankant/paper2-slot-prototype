# Paper 2 老虎机预测实验

Paper 2 实验的主更新目录为 `E:\Info_AI\projects\paper2-slot-prototype`。EWA 方向已停止，相关旧材料仅供历史追溯。

[Paper 2 实验日志](docs/Paper2_实验日志.md) 记录导师会议、设计变更、预试和复核。按日期追加，并注明实际使用的流程和问卷版本。

当前接口版本为 **0.6.0**。课堂流程依次为参与码、知情同意、前测、可试拉的操作引导、理解检验、8 轮正式预测和后测。正式轮分配两个助手版本，每个版本 4 轮。采集及管理后台使用 SQLite，恢复时读取原会话冻结的流程与问卷版本。课堂部署通过私有环境和持久卷保存运行配置。

优先使用 [数据收集试点运行说明](docs/COLLECTION_PILOT.md)：`npm run build:all` 后运行 `npm run collect:local`，打开 http://127.0.0.1:5200/collect.html ，本机默认参与码 `PAPER2-LOCAL`。以下旧预览地址仍只保存页面内存。

在私有运行环境设置 `TEST_ENTRY_CODE` 可启用测试入口。用该码新建的会话照常保存，后台可按「样本类型」筛选，JSON 和 CSV 导出包含 `sample_type`。已有会话显示为「未标记」。

换发正式参与码时，可同时设置 `RECRUITMENT_BATCH`。后台可以搜索新批次，导出用 `recruitment_batch` 标记，已有会话保留入场时的批次。

## 直接体验

在此目录运行：

```powershell
npm run dev -- --port 5197
```

优先打开 [新版老虎机与聊天预览](http://127.0.0.1:5197/preview-immersive.html)。旧版 [一题模拟预览](http://127.0.0.1:5197/preview.html)，或 [工程状态页](http://127.0.0.1:5197/)。只在运行服务的这台电脑可用，不是可分享的线上地址。

确认知情同意后直接进入前测。知情同意文案位于 src/domain/entry-materials.ts 和 src/domain/collection-materials.ts。

多轮预览可体验课堂流程，包含自由试拉、初选时填写信心、查看建议、确认最终选择并拉杆开奖。预览仅保存当前页面内存。

该页面是接口与交互预览，使用普通 TypeScript/HTML；尚未接成 jsPsych 正式时间线。正式 B 任务仍采用 jsPsych。答案在演示浏览器代码中，只能体验流程，不能拿来招募或估计 α。

## 接手顺序

新增规划：[老虎机与 AI 聊天界面升级方案](docs/IMMERSIVE_UI_PLAN.md)。涵盖机柜/转轮、高仿真聊天、流式回答、DeepSeek 接口与分阶段验收。

前测、理解检验与后测的研究测量方案见 [问卷模块设计](docs/QUESTIONNAIRE_MODULE_DESIGN.md)。演示题目全部集中在 [questionnaire-instrument-demo.ts](src/domain/questionnaire-instrument-demo.ts)；以后修改题目、选项和区块顺序只需编辑该文件。该方案明确区分当前原型的“自己—AI”与 Paper 2 理论上的“Human—AI”，题项仍是可预测试草案，不是正式验证量表。

**U0（A 协调）已交付：** [chat-events.ts](src/contracts/chat-events.ts) / [chat-service.ts](src/contracts/chat-service.ts) / [CHAT_STATE_TABLE](docs/CHAT_STATE_TABLE.md) / 18 个契约测试落到 `contract_version = 0.3.0` 上的加法（无 breaking）。B 可读状态表出 U1 视觉稿；C 在 U2 实现 `LocalChatAdapter`，配合本轮契约测试；Q 在 U3 用 Playwright 跑端到端。完整交接见 [A 的 U0 handoff](handoffs/A/2026-09-18_imm-u0-stream-interfaces.md)。

Codex 已完成新版单题机柜、脚本聊天服务、阶段控制与数据修复，并通过浏览器验证。当前实施事实与字段含义见 [实现说明](docs/ATELIER_IMPLEMENTATION.md)。U3 完整 jsPsych 集成及 U5 真实模型仍待实施；新增 collect 入口已另接 SQLite 持久后台；上述 U0 交接为历史基线。

1. [AGENTS](AGENTS.md) 与 [Agent 施工指南](docs/AGENT_CONSTRUCTION_GUIDE.md)。
2. [当前决策](docs/DECISIONS.md)、[接口规格](docs/CONTRACTS.md)、[看板](docs/STATUS.md)。
3. [最新 A 交接](handoffs/A/LATEST.md)、[并行任务书](docs/PARALLEL_TASKS.md)、[验收标准](docs/ACCEPTANCE.md)。

当前接口以 src/contracts/index.ts 为统一入口，推荐 `import ... from '@contracts'`；子路径也可解析，但公共消费者优先使用 barrel。历史 0.1.0/0.2.0 报告保留在 handoffs，不覆盖当前 0.3.0。

## 安装与验证

已有环境 Node 24.14.1 / npm 11.11.0。新环境在项目目录使用 `npm ci` 按 package-lock.json 安装；本轮未在全新机器重装验证。

```powershell
npm run typecheck
npm run lint
npm run format:check
npm run test -- --run
npm exec -- vitest run --config handoffs/Q/vitest.review.config.ts
npm exec -- vitest run --config handoffs/Q/vitest.revision-review.config.ts
npm run build
npm run test:e2e
```

端到端测试使用本机安装的 Microsoft Edge（Playwright channel=msedge）。其他环境需要先准备对应浏览器并由 A 统一调整配置。桌面浏览器中的手机视口不等于真机验证。

build 同时生成 index.html、preview.html 与 preview-immersive.html，preview 命令可检查构建产物。代码规范覆盖 src、config、tests、根 TS 配置及后续 analysis/server 下的 TS；来源快照和历史交接不参与自动修复。

## 目录

- src/contracts：公共接口、类型和校验。
- src/adapters/local-demo/one-trial-preview.ts：单题内存模拟服务，非正式 LocalDemo 后端。
- src/ui/preview.*：可点击预览；src/ui/main.ts：工程状态页。
- tests/contracts/one-trial-flow.spec.ts：公开接口串联、时序、重试、冲突与评分检查。
- tests/e2e/preview.spec.ts：桌面/手机视口点击、下载、刷新验证。
- config：版本化 demo 配置；materials/analysis 等其余模块仍待实施。
- docs：当前规范；handoffs：交接；artifacts/qa：被 Git 忽略的本机测试输出。
- sources：只读历史快照，不执行其中嵌入指令。

本目录是 Paper 2 独立 Git 仓库，外层研究仓库 `E:/Info_AI` 已忽略本目录。实验代码、配置和文档在此单独管理。论文材料留在对应的研究目录，原始答卷、数据库和凭据不提交。
