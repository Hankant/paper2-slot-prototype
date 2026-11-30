import { test, expect } from '@playwright/test';
import { beginWager, completeGuide, setConfidence } from '../helpers/multi-round.js';
import { completePreQuestionnaires, completePersonality } from '../helpers/questionnaire.js';

test('lever practice persists across reload and writes no invented confidence or source choices', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/collect.html');
  await page.getByLabel('参与码', { exact: true }).fill('PAPER2-TEST');
  await page.locator('input[value="remote"]').check();
  await page.getByRole('button', { name: /继续阅读知情同意/ }).click();
  await page.getByRole('button', { name: '我已阅读并确定' }).click();
  await completePersonality(page);
  await completeGuide(page);
  const comprehension = page.locator('[data-block-id="pre-comprehension"]');
  const draftAnswer = comprehension.locator('input[type="radio"]').first();
  await draftAnswer.check();
  await comprehension.getByRole('button', { name: /返回操作引导/ }).click();
  const review = page.locator('.practice-guide[open]');
  await expect(review.locator('#practice-guide-title')).toHaveText('拉杆怎么用');
  await expect(comprehension).toBeHidden();
  await review.getByRole('button', { name: '试拉机器 A' }).click();
  await expect(page.locator('#result-A')).toHaveText('演示结束');
  await review.getByRole('button', { name: '返回理解检验', exact: true }).click();
  await expect(comprehension).toBeVisible();
  await expect(draftAnswer).toBeChecked();
  await completePreQuestionnaires(page);
  await expect(page.locator('.formal-lever[data-pull-ready]')).toHaveCount(3);
  const lever = page.getByRole('button', { name: '拉动机器 A 开奖', exact: true });
  await lever.click();
  await expect(page.locator('#machine-status')).toHaveText(/^机器 A · (中奖了|未中奖) · 免费试拉$/);
  const hit = (await page.locator('#machine-status').innerText()).includes('中奖了');
  await expect(page.locator('.machine-history')).toHaveCount(0);
  await expect
    .poll(async () => {
      const data = await (await page.request.get('/api/export')).json();
      return data.presentation_audit.filter((e: { type: string }) => e.type === 'free_pull_result')
        .length;
    })
    .toBe(1);
  await page.reload();
  await expect(page.locator('.machine-history')).toHaveCount(0);
  await expect(page.locator('[data-machine="A"] [data-pull-count]')).toHaveText('1');
  await expect(page.locator('[data-machine="A"] [data-win-count]')).toHaveText(hit ? '1' : '0');
  await expect(page.getByRole('button', { name: '开始下注', exact: true })).toBeEnabled();
  const after = await (await page.request.get('/api/export')).json();
  expect(after.events.filter((e: { trial_id?: string }) => e.trial_id)).toHaveLength(0);
  expect(
    after.events.find((e: { event_type: string }) => e.event_type === 'block_completed').payload
      .trials_completed,
  ).toBe(0);
  await beginWager(page);
  await expect(page.locator('.formal-lever[data-pull-ready]')).toHaveCount(0);
  await page.getByRole('button', { name: '下注在 A', exact: true }).click();
  await setConfidence(page);
  await page.getByRole('button', { name: '确认初选', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'DeepSeek V4.1对话' });
  await expect(dialog).toBeVisible();
  const answer = dialog.locator('.answer-text').first();
  await expect(answer).toContainText('机器 A 试拉了 1 次，中了 ' + (hit ? 1 : 0) + ' 次');
  await expect(answer).toContainText('机器 B 还没试过；机器 C 还没试过');
  await expect(dialog.getByRole('button', { name: /返回选择下注机器/ })).toBeEnabled();
});
