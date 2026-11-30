import { test, expect, type Page } from '@playwright/test';
import { completePostQuestionnaires, completePreQuestionnaires } from '../helpers/questionnaire.js';
import {
  beginWager,
  enterBlock,
  rounds,
  nextRound,
  setConfidence,
} from '../helpers/multi-round.js';
async function enter(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/collect.html');
  await page.getByLabel('参与码', { exact: true }).fill('PAPER2-TEST');
  await page.locator('input[value="remote"]').check();
  await page.getByRole('button', { name: /继续阅读知情同意/ }).click();
  await page.getByRole('button', { name: '我已阅读并确定' }).click();
  await enterBlock(page);
  await rounds(page, 2);
  await completePreQuestionnaires(page);
  await enterBlock(page);
  await expect(page.getByRole('button', { name: '开始下注', exact: true })).toBeVisible();
}
async function predict(page: Page) {
  await beginWager(page);
  await page.getByRole('button', { name: '下注在 A', exact: true }).click();
  await setConfidence(page);
  await expect(page.getByRole('button', { name: '确认初选' })).toBeEnabled();
}
test('reward waits for acknowledgement and retry does not double count or skip result', async ({
  page,
}) => {
  await enter(page);
  await predict(page);
  await page.getByRole('button', { name: '确认初选', exact: true }).click();
  await page.getByRole('button', { name: /返回选择下注机器/ }).click();
  let lose = true;
  await page.route('**/api/events', async (route) => {
    const body = route.request().postDataJSON();
    if (
      lose &&
      body.events.some((e: { event_type: string }) => e.event_type === 'feedback_presented')
    ) {
      await route.fetch();
      await route.abort('failed');
    } else await route.continue();
  });
  await page.getByRole('button', { name: '下注在 C', exact: true }).click();
  const beforePull = await (await page.request.get('/api/export')).json();
  expect(
    beforePull.events.some(
      (event: { event_type: string }) => event.event_type === 'final_prediction_submitted',
    ),
  ).toBe(false);
  await page.getByRole('button', { name: '拉动机器 C 开奖', exact: true }).click();
  await expect(page.getByRole('alert')).not.toBeEmpty();
  await expect(page.locator('.score-number')).toHaveText('0');
  const result = page.locator('.round-result-dialog[open]');
  await expect(result.locator('.round-result-score')).toBeHidden();
  await expect(result.locator('#round-result-status')).toHaveText('点击屏幕重试');
  lose = false;
  await result.click();
  await expect(result.locator('.round-result-score')).toBeVisible();
  const data = await (await page.request.get('/api/export')).json();
  expect(
    data.events
      .filter((event: { event_type: string }) => event.event_type === 'final_prediction_submitted')
      .map((event: { payload: { machine_id: string } }) => event.payload.machine_id),
  ).toEqual(['C']);
  const feedback = data.feedbacks.find(
    (f: { trial_id: string }) => f.trial_id === 'formal-trial-0',
  );
  await expect(page.locator('.score-number')).toHaveText(String(feedback.points_awarded));
  await expect(page.locator('[data-machine="C"] [data-pull-count]')).toHaveText('1');
  await expect(page.locator('[data-machine="C"] [data-win-count]')).toHaveText(
    feedback.final_correct ? '1' : '0',
  );
  expect(
    data.events.filter(
      (e: { event_type: string; trial_id: string }) =>
        e.event_type === 'feedback_presented' && e.trial_id === 'formal-trial-0',
    ),
  ).toHaveLength(1);
  await page.reload();
  const restored = await (await page.request.get('/api/export')).json();
  expect(
    restored.feedbacks.find((f: { trial_id: string }) => f.trial_id === 'formal-trial-0')
      .points_awarded,
  ).toBe(feedback.points_awarded);
  await expect(page.locator('.round-counter').first()).toContainText(/02\s*\/\s*03/);
  await expect(page.locator('.questionnaire-overlay')).toHaveCount(0);
});
async function finalize(page: Page, id: string) {
  await page.getByRole('button', { name: `下注在 ${id}`, exact: true }).click();
  await page.getByRole('button', { name: `拉动机器 ${id} 开奖`, exact: true }).click();
  await expect(page.locator('#step-label')).toHaveText('本轮完成');
  await nextRound(page);
  await rounds(page, 2);
  await completePostQuestionnaires(page);
}
for (const width of [1280, 390])
  test(`mandatory advice durable export and completed reload ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await enter(page);
    await predict(page);
    await page.getByRole('button', { name: '确认初选', exact: true }).click();
    await page.getByRole('button', { name: /返回选择下注机器/ }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: '下注在 C' })).toBeEnabled();
    await finalize(page, 'C');
    await expect(page.getByRole('heading', { name: '感谢完成本次任务' })).toBeVisible();
    const before = await (await page.request.get('/api/export')).json();
    expect(before.completed).toBe(true);
    const formalPoints = before.trial_results
      .filter((t: { scores_excluded_from_formal: boolean }) => !t.scores_excluded_from_formal)
      .reduce(
        (sum: number, t: { feedback: { points_awarded: number } }) =>
          sum + t.feedback.points_awarded,
        0,
      );
    await expect(page.locator('.flow-completed h2')).toHaveText(`正式积分：${formalPoints}`);
    await expect(page.locator('.reward-code')).toHaveText(before.reward_code);
    expect(before.reward_code).toBe(`P2-${before.session.session_id.toUpperCase()}`);
    const summaries = await (
      await page.request.get('/api/admin/sessions', {
        headers: { Authorization: 'Bearer synthetic-test-admin-only' },
      })
    ).json();
    const summary = summaries.sessions.find(
      (s: { session_id: string }) => s.session_id === before.session.session_id,
    );
    expect(summary.formal_points).toBe(formalPoints);
    expect(summary.reward_cny).toBe(Math.round(formalPoints * 0.2 * 100) / 100);
    expect(before.feedbacks).toHaveLength(3);
    expect(before.feedback.final_correct).toBe(before.feedback.actual_winner_machine_id === 'C');
    expect(before.feedback.advice_evaluation.advice_exposed).toBe(true);
    expect(before.entry).not.toHaveProperty('entry_code');
    expect(before.session.metadata.participation_mode).toBe('remote');
    expect(new Set(before.presentation_audit.map((r: { id: string }) => r.id)).size).toBe(
      before.presentation_audit.length,
    );
    await page.reload();
    await expect(page.getByRole('heading', { name: '感谢完成本次任务' })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /下载全部记录/ }).click();
    await (await download).saveAs(`artifacts/collection-tests/export-${width}.json`);
    expect(await page.locator('body').evaluate((e) => e.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `artifacts/qa/collection-${width}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
test('lost write acknowledgement then reload retries original event IDs, without changing answer', async ({
  page,
}) => {
  await enter(page);
  let lose = true;
  await page.route('**/api/events', async (route) => {
    const body = route.request().postDataJSON();
    if (
      lose &&
      body.events.some(
        (e: { event_type: string; trial_id?: string }) =>
          e.event_type === 'prediction_submitted' && e.trial_id === 'formal-trial-0',
      )
    ) {
      await route.fetch();
      await route.abort('failed');
    } else await route.continue();
  });
  await beginWager(page);
  await page.getByRole('button', { name: '下注在 A', exact: true }).click();
  await setConfidence(page);
  await page.getByRole('button', { name: '确认初选', exact: true }).click();
  await expect(page.getByRole('alert')).not.toBeEmpty();
  lose = false;
  await page.reload();
  await expect(page.getByRole('button', { name: '确认初选' })).toBeVisible();
  await expect(page.locator('[data-machine="B"] .machine-select')).toBeDisabled();
  await setConfidence(page);
  await page.getByRole('button', { name: '确认初选', exact: true }).click();
  await page.getByRole('button', { name: /返回选择下注机器/ }).click();
  await expect(page.getByRole('button', { name: '下注在 C' })).toBeEnabled();
  const data = await (await page.request.get('/api/export')).json();
  expect(
    data.events.filter(
      (e: { event_type: string; trial_id?: string }) =>
        e.event_type === 'prediction_submitted' && e.trial_id === 'formal-trial-0',
    ),
  ).toHaveLength(1);
  expect(
    data.events.find(
      (event: { event_type: string; trial_id?: string }) =>
        event.event_type === 'prediction_submitted' && event.trial_id === 'formal-trial-0',
    ).payload.machine_id,
  ).toBe('A');
});
test('AI advice dialog survives reload, failed finish stays pending and retries', async ({
  page,
}) => {
  await enter(page);
  await predict(page);
  await page.getByRole('button', { name: '确认初选', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: /返回选择下注机器/ }).click();
  await expect(page.locator('.ai-choice-label:visible')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.ai-choice-label:visible')).toHaveCount(1);
  let fail = true;
  await page.route('**/api/finish', async (route) =>
    fail
      ? route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'NETWORK_UNAVAILABLE', message: '模拟提交失败' } }),
        })
      : route.continue(),
  );
  await finalize(page, 'B');
  await expect(page.getByRole('button', { name: '重试保存', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /重新体验/ })).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: '重试保存', exact: true }).click();
  await expect(page.getByRole('heading', { name: '感谢完成本次任务' })).toBeVisible();
  const data = await (await page.request.get('/api/export')).json();
  expect(data.completed).toBe(true);
  expect(data.feedbacks).toHaveLength(3);
  const events = data.events as Array<{ trial_id?: string; event_type: string }>;
  const firstFormal = events
    .filter((e) => e.trial_id === 'formal-trial-0')
    .map((e) => e.event_type);
  expect(firstFormal.filter((type) => type === 'advice_revealed')).toHaveLength(1);
  expect(firstFormal.indexOf('confidence_submitted')).toBeLessThan(
    firstFormal.indexOf('advice_revealed'),
  );
  expect(firstFormal.indexOf('advice_revealed')).toBeLessThan(
    firstFormal.indexOf('final_prediction_submitted'),
  );
  const admin = await (
    await page.request.get('/api/admin/export', {
      headers: { Authorization: 'Bearer synthetic-test-admin-only' },
    })
  ).json();
  const match = admin.sessions.find(
    (s: { session: { session_id: string } }) => s.session.session_id === data.session.session_id,
  );
  expect(match.events).toEqual(data.events);
  expect(match.feedback).toEqual(data.feedback);
});

test('confidence must be rated before the independent prediction can be confirmed', async ({
  page,
}) => {
  await page.goto('/collect.html');
  await page.getByLabel('参与码', { exact: true }).fill('PAPER2-TEST');
  await page.locator('input[value="remote"]').check();
  await page.getByRole('button', { name: /继续阅读知情同意/ }).click();
  await page.getByRole('button', { name: '我已阅读并确定' }).click();
  await enterBlock(page);

  await rounds(page, 2);
  await completePreQuestionnaires(page);
  await enterBlock(page);

  // 未评估：滑杆不显示任何百分比，确认按钮保持禁用
  await beginWager(page);
  await expect(page.locator('.confidence-dialog')).toBeHidden();
  await page.getByRole('button', { name: '下注在 A', exact: true }).click();
  const confidenceDialog = page.getByRole('dialog', { name: '你认为自己猜中的概率是多少？' });
  await expect(confidenceDialog).toBeVisible();
  await expect(confidenceDialog.locator('label strong')).toHaveText('自己');
  await expect(confidenceDialog.locator('#confidence-value')).toHaveText('未评估');
  await expect(page.getByRole('button', { name: '确认初选' })).toBeDisabled();

  // 评估之后：按钮解禁，并显示实际提交的数值
  await setConfidence(page, 40);
  await expect(page.getByRole('button', { name: '确认初选' })).toBeEnabled();
  await expect(page.locator('#confidence-value')).toHaveText('40%');
  await page.getByRole('button', { name: '确认初选', exact: true }).click();
  await expect(confidenceDialog).toBeHidden();
  await expect(page.locator('.assistant-dialog[open]')).toBeVisible();
  await page.getByRole('button', { name: /返回选择下注机器/ }).click();
  // 等阶段推进到来源选择，说明预测与信心已落库
  await expect(page.getByRole('button', { name: '下注在 C' })).toBeEnabled();

  // 提交到服务器的是被评估过的数值
  const data = await (await page.request.get('/api/export')).json();
  const confidence = data.events.find(
    (e: { event_type: string }) => e.event_type === 'confidence_submitted',
  );
  expect(confidence.payload.confidence_percent).toBe(40);
});
