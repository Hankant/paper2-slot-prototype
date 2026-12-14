# AI 先建议版的可拖动悬浮球

2026-12-14，v13，接口 0.6.0。基于 [上一版消息卡](2026-12-14-advice-notice.md)。TEST 直接链接路径为 `/test.html?order=ai-first&step=trial:formal:0`。旧的六秒收起逻辑与信封卡已移除。正式课堂保留原批次配置。

## 实现

- `src/ui/atelier/advice-notice.ts`、`src/ui/atelier/orb-drag.ts`、`src/ui/preview-immersive.ts`、`src/ui/preview-immersive.css` 实现悬浮球、角标、独立推荐气泡和拖动。轻点球或气泡均可打开对话。用指针捕获区分拖动和点击，偏移达到 6 个 CSS 像素才拖动。球在机柜上方，原生对话框在球上方。松手时优先避开下注、拉杆、推荐气泡和测试工具栏。屏幕尺寸变化后调整位置。同一页面的同一实验跨轮保留位置，刷新或重新进入会重置。拉杆后隐藏。自由拖动可能遮住机柜上的部分统计文字。
- `src/ui/atelier/chat-panel.ts` 与 `src/experiment/immersive-run.ts` 在 v13 选机期间复用已有 ChatPanel 和当前轮的模拟回答。首次打开自动发出标准问题，可以追问。再次打开保留当轮对话。拉杆前可直接选机，关闭对话不重复推进实验。沿用 chat_opened、chat_closed 等记录，打开界面不证明已读。不再以旧消息卡的自动展开事件表示打开对话。
- `src/ui/atelier/practice-guide.ts`、`src/ui/continuous-practice-flow.ts` 更新试玩说明。`tests/e2e/ai-first.spec.ts`、`tests/e2e/test-entry.spec.ts`、`tests/collection-e2e/admin-questionnaire.spec.ts` 更新回归覆盖。

## 测试

- `npm.cmd run typecheck`、`npm.cmd run lint`、`git diff --check`、`vite.cmd build --outDir ../../artifacts/qa/order-review/dist`、`vite.cmd build --config vite.server.config.ts --outDir artifacts/qa/order-review/dist-server` 通过。`npm.cmd run test:run -- --maxWorkers=3 --minWorkers=1` 通过 179 项，原有可选负载测试跳过。
- `node tools/ai-first-offline.ts artifacts/qa/order-review/previews` 打包，设置 AI_FIRST_PREVIEW、SELF_FIRST_PREVIEW 和 PLAYWRIGHT_PORT 后，`npm.cmd run test:e2e -- tests/e2e/ai-first.spec.ts tests/e2e/immersive.spec.ts tests/e2e/test-entry.spec.ts --fully-parallel --workers=4 --output artifacts/qa/orb-e2e` 通过 10 项。两种顺序各跑 8 轮。
- `playwright.cmd test --config artifacts/qa/order-review/browser-check.ts tests/collection-e2e/admin-questionnaire.spec.ts --project=loopback` 使用临时 SQLite。早期一次首个参与码页超时，最终版全套 5 项通过，覆盖对话打开后建议一致、锁定选择后刷新和结果导出。
- `node artifacts/qa/order-review/check-orb.cjs` 用本机独立构建检查 320、390 和 1280 像素。触摸为 Edge 模拟，未做真机检查。
- 2026-12-14 22:17 云端部署验收：腾讯云 `paper2collect-collect-1` 已切换至镜像 `paper2-collection:orb-20261214`（`0c4bd62d559e`）且处于 `healthy`，回退镜像 `paper2-collection:notice-20261214`（`53d0a8a7a6f8`）与原文件留存。公网 `https://124.156.167.94/test.html` 已加载 `assets/test-DqnnR7hA.js` 与悬浮球逻辑，线上 128 个会话（101 个完成）、课堂配置 `revision 5` 保持不变。本机默认 `dist/`、`dist-server/` 已通过 `npm run build:all`、`npm run lint`、`npm run test:run`（179 passed）和 `tests/e2e/test-entry.spec.ts`（3 passed）同步验证并推送至 `origin/main`。
