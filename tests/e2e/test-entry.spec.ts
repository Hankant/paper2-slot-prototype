import { expect, test } from '@playwright/test';

test('TEST entry allows free switching across orders, formal rounds, questionnaires, and completion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/test.html');

  await expect(page.locator('.test-dock')).toBeVisible();
  await expect(page.locator('#accept')).toBeVisible();

  // Jump directly to formal round 1 (self-first v12)
  await page.locator('[data-jump-step="trial:formal:0"]').click();
  await expect(page.getByRole('region', { name: '三台老虎机' })).toBeVisible();
  await expect(page.getByText(/01\s*\/\s*08/)).toBeVisible();
  await expect(page.locator('#test-step-select')).toHaveValue('trial:formal:0');

  // Switch order in-place to AI-first (v11), staying at formal round 1
  await page.locator('[data-switch-order="ai-first"]').click();
  await expect(page.locator('[data-switch-order="ai-first"]')).toHaveClass(/active/);
  await expect(page.locator('#test-step-select')).toHaveValue('trial:formal:0');
  await expect(page.getByRole('region', { name: '三台老虎机' })).toBeVisible();
  await expect(page.getByRole('button', { name: /开始下注 · 先看 AI 建议/ })).toBeVisible();

  // Jump straight to round 5 (version switch) and capture screenshot
  await page.locator('[data-jump-step="trial:formal:4"]').click();
  await expect(page.locator('#test-step-select')).toHaveValue('trial:formal:4');
  await expect(page.getByText(/05\s*\/\s*08/)).toBeVisible();
  await page.screenshot({ path: 'artifacts/qa/test-entry-preview.png', fullPage: false });

  // Jump to a specific post-task questionnaire block via dropdown
  await page.locator('#test-step-select').selectOption('q:mid-flc');
  await expect(page.locator('[data-block-id="mid-flc"]')).toBeVisible();

  // Jump straight to completion page
  await page.locator('[data-jump-step="completed"]').click();
  await expect(page.locator('.flow-completed')).toBeVisible();

  // Collapse and re-expand dock
  await page.locator('#test-dock-collapse').click();
  await expect(page.locator('#test-dock-expand')).toBeVisible();
  await page.locator('#test-dock-expand').click();
  await expect(page.locator('.test-dock')).toBeVisible();
});
