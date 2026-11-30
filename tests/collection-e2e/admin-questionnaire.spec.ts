import { test, expect, type Page } from '@playwright/test';
import { enterBlock, rounds } from '../helpers/multi-round.js';
import { completeQuestionnaireBlock } from '../helpers/questionnaire.js';

async function entry(page: Page, code = 'PAPER2-TEST') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/collect.html');
  await page.getByLabel('参与码', { exact: true }).fill(code);
  await page.locator('input[value="remote"]').check();
  await page.getByRole('button', { name: /继续阅读知情同意/ }).click();
  await page.getByRole('button', { name: '我已阅读并确定' }).click();
  await completeQuestionnaireBlock(page, 'pre-mps');
  await expect(page.locator('.practice-room')).toBeVisible();
}

test('test code saves answers with a separate sample type and admin export marker', async ({
  page,
  context,
}) => {
  await entry(page, 'test');
  await page.reload();
  const saved = await (await page.request.get('/api/export')).json();
  expect(saved.session.sample_type).toBe('test');
  expect(saved.entry).not.toHaveProperty('entry_code');
  expect(saved.events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        event_type: 'questionnaire_block_submitted',
        payload: expect.objectContaining({ block_id: 'pre-mps' }),
      }),
    ]),
  );

  const admin = await context.newPage();
  await admin.goto('/admin.html');
  const token = 'synthetic-test-admin-only';
  await admin.getByLabel('管理员密钥').fill(token);
  await admin.getByRole('button', { name: '进入控制台' }).click();
  const row = admin.locator('#sessions tr').filter({ hasText: saved.session.session_id });
  await expect(row.getByText('测试', { exact: true })).toBeVisible();
  await admin.getByLabel('样本类型').selectOption('formal');
  await expect(row).toHaveCount(0);
  await admin.getByLabel('样本类型').selectOption('test');
  await expect(row).toBeVisible();
  const headers = { Authorization: `Bearer ${token}` };
  const selector = `session_ids=${saved.session.session_id}`;
  const json = await (await admin.request.get(`/api/admin/export?${selector}`, { headers })).json();
  expect(json.sessions).toHaveLength(1);
  expect(json.sessions[0].sample_type).toBe('test');
  const csv = await (
    await admin.request.get(`/api/admin/export?format=csv&${selector}`, { headers })
  ).text();
  expect(
    csv
      .trim()
      .split('\r\n')
      .map((line) => line.split(',').at(-1)),
  ).toEqual(['sample_type', 'test']);
});

test('practice hides rewards; questionnaire reload preserves order, answers and wrong attempts', async ({
  page,
}) => {
  await entry(page);
  await enterBlock(page);
  await expect(page.locator('.score-counter')).toHaveCount(0);
  await rounds(page, 2);
  await expect(page.locator('[data-block-id="pre-comprehension"]')).toBeVisible();
  await expect(page.locator('[data-block-id="pre-prior-beliefs"]')).toHaveCount(0);
  await page.locator('input[value="historical_best"]').check();
  await page.locator('input[value="machine_a"]').check();
  await page.locator('[data-block-id="pre-comprehension"] button[type="submit"]').click();
  await expect(page.getByText(/初选会单独记录/)).toBeVisible();
  await page.reload();
  await expect(page.locator('input[value="historical_best"]')).toBeChecked();
  await expect(page.locator('input[value="machine_a"]')).toBeChecked();
  await completeQuestionnaireBlock(page, 'pre-comprehension');
  const data = await (await page.request.get('/api/export')).json();
  expect(
    data.events.find(
      (e: { event_type: string; payload: { block_id?: string } }) =>
        e.event_type === 'questionnaire_block_submitted' &&
        e.payload.block_id === 'pre-comprehension',
    ).payload.comprehension_errors,
  ).toEqual([
    { item_id: 'COMP_TARGET', incorrect_count: 1 },
    { item_id: 'COMP_FINAL_MACHINE', incorrect_count: 1 },
  ]);
  await enterBlock(page);
  await expect(page.locator('.practice-persistent-banner')).toHaveCount(0);
  await expect(page.locator('.score-counter')).toBeVisible();
});

test('admin authorization, publish, frozen existing session, filter and export', async ({
  page,
  context,
}) => {
  const headers = { Authorization: 'Bearer synthetic-test-admin-only' };
  expect((await page.request.get('/api/admin/config')).status()).toBe(401);
  const original = await (await page.request.get('/api/admin/config', { headers })).json();
  try {
    await entry(page);
    const old = await (await page.request.get('/api/export')).json();
    const admin = await context.newPage();
    await admin.goto('/admin.html');
    await admin.getByLabel('管理员密钥').fill('synthetic-test-admin-only');
    await admin.getByRole('button', { name: '进入控制台' }).click();
    await expect(admin.locator('#kpi-online-devices')).toContainText(/[1-9]\d*台/);
    await expect(admin.locator('#kpi-completed-data')).toContainText(/累计建档会话共 [1-9]\d* 份/);
    await expect(admin.locator('#devices-body')).toContainText(old.session.session_id.slice(0, 8));
    await expect(admin.locator('#flow .flow-row')).toHaveCount(5);
    await admin.getByLabel('上移模块 3').click();
    await admin.locator('[data-round="2"]').fill('4');
    await admin.getByLabel('reward_per_point_cny 1', { exact: true }).fill('0.2');
    await admin.getByRole('button', { name: '添加条件' }).click();
    await admin.getByLabel('ai_hit_rate 2', { exact: true }).fill('40');
    await admin.getByRole('button', { name: '发布配置（仅新会话）' }).click();
    await expect(admin.locator('#notice')).toContainText('已发布');
    const published = await (await admin.request.get('/api/admin/config', { headers })).json();
    expect(published.revision).toBe(original.revision + 1);
    expect(published.config.plan.modules[0].kind).toBe('questionnaire');
    expect(published.config.conditions[1].ai_hit_rate).toBe(0.4);
    expect((await (await page.request.get('/api/export')).json()).session).toEqual(old.session);
    const conflict = await admin.request.post('/api/admin/config', {
      headers,
      data: { expected_revision: original.revision, config: original.config },
    });
    expect(conflict.status()).toBe(409);
    await admin.locator('#search').fill(old.session.session_id);
    await expect(admin.locator('#sessions tr')).toHaveCount(1);
    const download = admin.waitForEvent('download');
    await admin.locator('#json').click();
    expect((await download).suggestedFilename()).toContain('.json');
    await admin.screenshot({ path: 'artifacts/qa/admin-console.png', fullPage: true });
    const freshContext = await context.browser()!.newContext();
    const fresh = await freshContext.newPage();
    // New context isolates the participant cookie; use the same absolute origin.
    await fresh.goto(new URL('/collect.html', page.url()).href);
    await fresh.getByLabel('参与码', { exact: true }).fill('PAPER2-TEST');
    await fresh.locator('input[value="remote"]').check();
    await fresh.getByRole('button', { name: /继续阅读知情同意/ }).click();
    await fresh.getByRole('button', { name: '我已阅读并确定' }).click();
    await expect(fresh.locator('[data-block-id="pre-mps"]')).toBeVisible();
    const next = await (await fresh.request.get(new URL('/api/export', page.url()).href)).json();
    expect(next.session.configuration_revision).toBe(published.revision);
    expect(next.session.assignment_method).toBe('equal_random');
    expect(next.session.experiment_plan.version).toEqual(published.config.plan.version);
    expect(
      next.session.experiment_plan.modules.map(
        (m: { kind: string; block_ids?: string[] }) => m.block_ids?.slice().sort() ?? m.kind,
      ),
    ).toEqual(
      published.config.plan.modules.map(
        (m: { kind: string; block_ids?: string[] }) => m.block_ids?.slice().sort() ?? m.kind,
      ),
    );
    await freshContext.close();

    await admin.getByRole('button', { name: '载入随机两版本 8 轮流程' }).click();
    await expect(admin.locator('#ai-schedule-hint')).toContainText('DeepSeek V4.1 Flash 52%');
    await expect(admin.getByLabel('ai_hit_rate 1', { exact: true })).toBeDisabled();
    expect(
      (await (await admin.request.get('/api/admin/config', { headers })).json()).revision,
    ).toBe(published.revision);
    await admin.getByRole('button', { name: '发布配置（仅新会话）' }).click();
    await expect(admin.locator('#notice')).toContainText('已发布');
    const scheduled = await (await admin.request.get('/api/admin/config', { headers })).json();
    expect(scheduled.config.plan.version).toBe('flow-mechanism-paired-ai-versions-v10');
    expect(scheduled.config.conditions).toEqual(published.config.conditions);
    expect((await (await page.request.get('/api/export')).json()).session).toEqual(old.session);
  } finally {
    const latest = await (await page.request.get('/api/admin/config', { headers })).json();
    const restored = await page.request.post('/api/admin/config', {
      headers,
      data: { expected_revision: latest.revision, config: original.config },
    });
    expect(restored.status()).toBe(200);
  }
});
