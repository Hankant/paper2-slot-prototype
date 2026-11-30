import { test, expect } from '@playwright/test';

test('invalid entry code stays on access page; valid code advances without opening a session', async ({
  page,
}) => {
  await page.goto('/collect.html');
  const code = page.getByLabel('参与码', { exact: true });
  const next = page.getByRole('button', { name: /继续阅读知情同意/ });
  await code.fill('INVALID-CODE');
  await next.click();
  await expect(page.getByRole('alert')).toContainText('参与码无效');
  await expect(code).toHaveValue('INVALID-CODE');
  await expect(code).toHaveAttribute('aria-invalid', 'true');
  await page.screenshot({ path: 'artifacts/qa/entry-validation-invalid.png', fullPage: true });
  await expect(page.locator('#consent-title')).toHaveCount(0);
  expect((await page.request.get('/api/session')).status()).toBe(401);
  await code.fill('PAPER2-TEST');
  await expect(page.getByRole('alert')).toBeEmpty();
  await next.click();
  await expect(page.locator('#consent-title')).toBeVisible();
  const details = page.locator('.consent-details');
  const body = details.locator('.consent-sections');
  await expect(body).toBeHidden();
  const summary = page.locator('.consent-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('AI会给你建议，但是你可以不听，它也不一定对。');
  await expect(summary.locator('strong')).toHaveText('匿名');
  await expect(summary).toContainText('不会收集姓名、学号等身份信息。');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await details.locator('summary').click();
  await expect(body).toBeVisible();
  await expect(body).toContainText('参与内容');
  await expect(body).toContainText('记录如何保存');
  await details.locator('summary').click();
  await expect(body).toBeHidden();
  expect((await page.request.get('/api/session')).status()).toBe(401);
  expect((await page.context().cookies()).some((cookie) => cookie.name === 'collect_session')).toBe(
    false,
  );
  await page.screenshot({ path: 'artifacts/qa/entry-validation-valid.png', fullPage: true });
  await page.route('**/api/session', (route) => route.abort('failed'));
  await page.getByRole('button', { name: '我已阅读并确定' }).click();
  const retry = page.getByRole('button', { name: '重试进入实验' });
  await expect(retry).toBeVisible();
  await page.unroute('**/api/session');
  await retry.click();
  await expect(page.getByRole('heading', { name: '一般看法与做事方式' })).toBeVisible();
  await expect(page.locator('[data-block-id="pre-mps"]')).toBeVisible();
  await expect(page.locator('#start')).toHaveCount(0);
  expect((await page.request.get('/api/session')).status()).toBe(200);
});

test('validation connection failure stays on access page and can retry', async ({ page }) => {
  await page.goto('/collect.html');
  await page.route('**/api/entry/validate', (route) => route.abort('failed'));
  await page.getByLabel('参与码', { exact: true }).fill('PAPER2-TEST');
  await page.getByRole('button', { name: /继续阅读知情同意/ }).click();
  await expect(page.getByRole('alert')).toContainText('网络');
  await expect(page.locator('#consent-title')).toHaveCount(0);
  await page.unroute('**/api/entry/validate');
  await page.getByRole('button', { name: /继续阅读知情同意/ }).click();
  await expect(page.locator('#consent-title')).toBeVisible();
});
