# AI 先建议版的自动消息

2026-12-14 已部署。基于 [v13](2026-12-14-v13.md)，接口沿用 0.6.0。自由预览用 `/test.html?order=ai-first&step=trial:formal:0`。课堂配置仍为 revision 5，v10。没有切换正式批次。

## 范围

- `src/ui/atelier/advice-notice.ts`、`src/ui/preview-immersive.ts` 和 `src/ui/preview-immersive.css` 提供每轮居中的信封消息、建议原文与机台高亮。版本切换轮在确认切换后显示。默认 6 秒自动收起，试拉、下注、明显滚动或主动关闭也会收起。标题持续显示推荐机台，手动回看不设超时。恢复拉杆后已锁定的试次时不重弹。沿用原先的终选信心、开奖与换台路径。
- `src/ui/atelier/practice-guide.ts`、`src/ui/continuous-practice-flow.ts` 更新引导。`src/bootstrap-test.ts`、`src/ui/test-dock.css` 调整 TEST 页工具栏。`tests/e2e/ai-first.spec.ts`、`tests/e2e/test-entry.spec.ts`、`tests/collection-e2e/admin-questionnaire.spec.ts` 更新回归测试。
- `advice_notice_visibility` 记录消息展开或收起及原因，不能用来证明参与者阅读了建议。手机窄屏下消息暂时覆盖部分命中率信息，可提前收起。6 秒为当前界面默认值，未经过阅读时长实验校准。

## 验证

- `npm.cmd run typecheck`、`npm.cmd run lint`、`vite.cmd build --outDir ../../artifacts/qa/order-review/dist`、`vite.cmd build --config vite.server.config.ts --outDir artifacts/qa/order-review/dist-server` 和 `git diff --check` 均通过。`npm.cmd run test:run -- --maxWorkers=3 --minWorkers=1` 通过 179 项，跳过原有可选负载测试。
- `node tools/ai-first-offline.ts artifacts/qa/order-review/previews` 打包，设置 AI_FIRST_PREVIEW 和 SELF_FIRST_PREVIEW 后，`npm.cmd run test:e2e -- tests/e2e/ai-first.spec.ts tests/e2e/immersive.spec.ts tests/e2e/test-entry.spec.ts --fully-parallel --workers=4 --output artifacts/qa/notice-e2e` 通过 9 项，覆盖两种顺序各八轮。`playwright.cmd test --config artifacts/qa/order-review/browser-check.ts tests/collection-e2e/admin-questionnaire.spec.ts --project=loopback` 通过 5 项，使用隔离临时库。
- 云端比对 10 个文件，隔离构建并检查入口后执行 `docker compose -p paper2collect -f deploy/docker-compose.yml up -d --no-build --no-deps --force-recreate --wait --wait-timeout 75 collect`。新镜像 `paper2-collection:notice-20261214` 健康。切换前后 128 个会话、101 个完成、6962 条事件，0 个进行中。旧镜像 `paper2-collection:order-v13-20261214` 和原文件 `~/paper2-20261214-notice/original/` 留存。如需回退，先核对批次和在线状态，恢复上版镜像与源文件，保留现有数据卷。
- `node artifacts/qa/order-review/check-screen.cjs https://124.156.167.94` 在 Edge 320、390、1280 像素均通过。核对消息文字与机柜一致、回看、试拉、换台、等信心时持续转动、提交后开奖及下一轮新建议。390 像素另测定时收起。TEST 无采集 API 请求。未用真机验证，未在正式库创建会话，未验证实际阅读率。
