# 2026-12-14 决策顺序和开奖反馈

接口 0.6.0，基线 main 028cdb0。保留工作目录原有改动。仅在本地验证，未修改实际采集配置、数据库、历史会话或远端。

## 入口与规则

| 预览入口 | 顺序 | 开奖时逐项比对的选择 |
| --- | --- | --- |
| `/preview-immersive.html?order=ai-first`，v11 | AI 建议 → 选机 → 报告把握 → 可改选 → 拉杆 | AI 建议、终选 |
| `/preview-immersive.html?order=self-first`，v12 | 独立选机 → 报告把握 → AI 建议 → 可改选 → 拉杆 | 独立初选、AI 建议、终选 |

无参数预览保留 v10。控制台有两个独立的八轮预设，载入只改草稿，发布仅影响新会话。没有新增顺序随机分组。两版均保留两个模拟助手版本各四轮、原有量表和计分方式。引导和理解题按流程表述，两版任务后问卷共用题目，明确无建议时的个人估计和最后一版助手的估计。

正式开奖后刷新三台机器的转轮，只有实际中奖机显示三个相同图案。每项预测分别与同一台中奖机比对。仅拉杆确认的终选计分，命中加 10 分，否则 0 分。免费试拉不计分。

采集端导出逐轮结果包含 `advice_timing`。v11 的 `prediction_submitted` 是看完建议后的首次选择，写入 `post_advice_initial`。该版的 `independent`、`independent_correct`、`independent_matches_advice`、`switched_to_advice` 和事件字段 `changed_after_advice` 均为空，分析时不能填成错误或未转换。v12 保留独立初选，`post_advice_initial` 为空。两版信心报告相对于建议的先后时点不同。离线下载的是本次预览的事件及反馈 JSON，刷新或关闭就会清空本页记录。

## 修改范围

- 流程和数据定义在 `src/contracts/{experiment-plan,envelopes,trial-types,validators}.ts`、`src/domain/{experiment-plan,advice-evaluation,questionnaire-instrument-demo}.ts`、`src/experiment/immersive-run.ts`、`src/adapters/local-demo/one-trial-preview.ts`、`server/app.ts`。
- 入口和界面在 `src/admin.ts`、`src/bootstrap-immersive.ts`、`src/ui/{experiment-flow,continuous-practice-flow,preview-immersive}.ts`、`src/ui/preview-immersive.css`、`src/ui/atelier/{practice-guide,chat-panel,round-result}.ts`。
- 离线打包在 `tools/ai-first-offline.ts`。两个 HTML 和两张实际测试截图放在 `E:/Info_AI/outputs/Paper2/self_pilot_2026-12-14/`。
- 测试在 `tests/domain/round-result.spec.ts`、`tests/e2e/ai-first.spec.ts`、`tests/server/mechanism-questionnaire.spec.ts`、`tests/collection-e2e/admin-questionnaire.spec.ts`。

## 本地验证

从工程目录执行以下命令。前后端构建写入独立目录。浏览器采集测试使用工程原有测试启动脚本的副本、临时 SQLite、模拟会话和仅指向独立构建的 Playwright 配置。

```powershell
node tools/ai-first-offline.ts '../../outputs/Paper2/self_pilot_2026-12-14'
npm.cmd run typecheck
npm.cmd run lint
node_modules\.bin\vite.cmd build --outDir ../../artifacts/qa/order-review/dist
node_modules\.bin\vite.cmd build --config vite.server.config.ts --outDir artifacts/qa/order-review/dist-server
npm.cmd run test:run -- --maxWorkers=3 --minWorkers=1
$env:AI_FIRST_PREVIEW='file:///E:/Info_AI/outputs/Paper2/self_pilot_2026-12-14/Paper2_AI先建议_8轮离线预览.html'
$env:SELF_FIRST_PREVIEW='file:///E:/Info_AI/outputs/Paper2/self_pilot_2026-12-14/Paper2_个人先选_8轮离线预览.html'
$env:PLAYWRIGHT_PORT='5291'
npm.cmd run test:e2e -- tests/e2e/ai-first.spec.ts tests/e2e/immersive.spec.ts --fully-parallel --workers=4 --output artifacts/qa/order-review-e2e
node_modules\.bin\playwright.cmd test --config artifacts/qa/order-review/browser-check.ts tests/collection-e2e/admin-questionnaire.spec.ts --project=loopback
```

类型检查、lint 和两端构建通过。175 项测试通过，既有可选 50 人负载测试跳过。分项反馈测试遍历 108 种组合。7 项预览浏览器检查及 4 项隔离采集浏览器检查通过。离线两版均用 1280 和 390 像素视口完成免费试拉、八轮预测、问卷和导出，检查转轮、计分和每轮事件。临时采集测试检查发布流程、旧会话隔离、看完建议后刷新、导出和服务重启。未做手机真机、正式网络、实际支付或真实参与者验证。
