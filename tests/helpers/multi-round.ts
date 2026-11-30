import { expect, type Page } from '@playwright/test';
import { completePersonality, completeMidQuestionnaires } from './questionnaire.js';

/** 信心滑杆在确认独立预测前必须被显式拖动，否则按钮保持禁用。 */
export async function setConfidence(page: Page, value = 50): Promise<void> {
  await page.locator('#confidence').evaluate((element, raw) => {
    const input = element as HTMLInputElement;
    input.value = String(raw);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

export async function enterBlock(page: Page): Promise<void> {
  await expect(
    page.locator('[data-block-id="pre-mps"], .block-gate, .practice-room, .machine-stage'),
  ).toBeVisible();
  if (await page.locator('[data-block-id="pre-mps"]').count()) await completePersonality(page);
  await expect(page.locator('.block-gate, .practice-room, .machine-stage').first()).toBeVisible();
  if (await page.locator('.practice-room, .machine-stage').count()) {
    if (await page.locator('[data-guide-auto="true"]').count()) return;
    if (await page.locator('.practice-guide[open]').count()) await completeGuide(page);
    return;
  }
  await page.getByRole('button', { name: /开始试玩|开始正式实验/ }).click();
  await expect(page.locator('.slot-cabinet')).toHaveCount(3);
}
export async function beginWager(page: Page): Promise<void> {
  const start = page.locator('.start-wager');
  if (await start.isVisible()) await start.click();
}

export async function selfRound(page: Page, inspectAdvice?: () => Promise<void>): Promise<void> {
  if (await page.locator('.practice-room').count()) {
    const count = Number((await page.locator('#pull-count').innerText()).split('/')[0]);
    await page.getByRole('button', { name: '拉动机器 A', exact: true }).click();
    await expect(page.locator('#pull-count')).toContainText(`${count + 1} /`);
    return;
  }
  await prepareFollowingRound(page);
  await beginWager(page);
  await page.getByRole('button', { name: /^(下注在|选择机器) A$/ }).click();
  await setConfidence(page);
  if (await page.locator('.formal-lever').count()) {
    const mandatory = page.getByRole('button', { name: '确认初选', exact: true });
    if (await mandatory.count()) {
      await mandatory.click();
      await inspectAdvice?.();
      await page.getByRole('button', { name: /返回选择下注机器|返回并确认最终预测/ }).click();
    } else await page.getByRole('button', { name: /依据自己判断/ }).click();
    const change = page.getByRole('button', { name: '下注在 C', exact: true });
    if (await change.count()) await change.click();
    await page.getByRole('button', { name: '拉动机器 C 开奖', exact: true }).click();
    await expect(page.locator('#step-label')).toHaveText('本轮完成');
    return;
  }
  await page.getByRole('button', { name: /确认独立预测/ }).click();
  await page.getByRole('button', { name: /依据自己判断/ }).click();
  await page.getByRole('button', { name: '选择机器 C', exact: true }).click();
  await page.getByRole('button', { name: /锁定最终预测/ }).click();
  await page.getByRole('button', { name: '拉杆开奖', exact: true }).click();
  await expect(page.locator('#step-label')).toHaveText('本轮完成');
}
export async function prepareFollowingRound(page: Page): Promise<void> {
  await expect(
    page.locator('.questionnaire-overlay, .slot-cabinet, .block-gate').first(),
  ).toBeVisible();
  if (await page.locator('[data-block-id^="mid-"]').count()) {
    await completeMidQuestionnaires(page);
    await enterBlock(page);
  }
}
export async function nextRound(page: Page): Promise<void> {
  if (await page.locator('.practice-room').count()) {
    const counts = (await page.locator('#pull-count').innerText()).split('/').map(Number);
    if (counts[0] !== counts[1]) return;
    const button = page.getByRole('button', { name: /开始下注|试玩完成，继续/ });
    if (await button.isEnabled()) {
      await button.click();
      await expect(page.locator('.practice-room')).toHaveCount(0);
    }
    return;
  }
  const result = page.locator('.round-result-dialog[open]');
  if (await result.count()) {
    await expect(result.locator('#round-result-status')).toContainText('点击屏幕进入');
    await result.click({ position: { x: 12, y: 12 } });
    await expect(result).toHaveCount(0);
    return;
  }
  await page.getByRole('button', { name: '继续 →', exact: true }).click();
  await expect(page.getByRole('button', { name: '继续 →', exact: true })).toHaveCount(0);
}
export async function completeGuide(page: Page): Promise<void> {
  const guide = page.locator('.practice-guide[open]');
  await expect(guide).toBeVisible();
  const total = Number((await guide.locator('.practice-guide-step').innerText()).split('/')[1]);
  expect(total).toBeGreaterThan(0);
  for (let step = 1; step <= total; step++) {
    await expect(guide.locator('.practice-guide-step')).toHaveText(step + ' / ' + total);
    await guide.locator('.practice-guide-next').click();
  }
  await expect(guide).toHaveCount(0);
}

export async function rounds(page: Page, count: number): Promise<void> {
  if (await page.locator('[data-guide-auto="true"]').count()) {
    await completeGuide(page);
    await expect(page.locator('[data-block-id="pre-comprehension"]')).toBeVisible();
    return;
  }
  if (await page.locator('[data-guide-only="true"]').count()) {
    await page.getByRole('button', { name: '继续', exact: true }).click();
    await expect(page.locator('.practice-room')).toHaveCount(0);
    return;
  }
  for (let i = 0; i < count; i++) {
    await selfRound(page);
    await nextRound(page);
  }
}
