import { test, expect } from '@playwright/test';
import { completePostQuestionnaires, completePreQuestionnaires } from '../helpers/questionnaire.js';
import {
  beginWager,
  enterBlock,
  rounds,
  nextRound,
  setConfidence,
} from '../helpers/multi-round.js';

test(`non-secure HTTP mandatory advice: consent, prediction, completion, reload and export`, async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/collect.html');
  // No stubs or secure-origin flags: browser must really disable these APIs.
  expect(
    await page.evaluate(() => ({
      secure: isSecureContext,
      uuid: typeof crypto.randomUUID,
      subtle: typeof crypto.subtle,
      random: typeof crypto.getRandomValues,
    })),
  ).toEqual({ secure: false, uuid: 'undefined', subtle: 'undefined', random: 'function' });
  await page.getByLabel('参与码', { exact: true }).fill('PAPER2-TEST');
  await page.getByRole('button', { name: /继续阅读知情同意/ }).click();
  await page.getByRole('button', { name: '我已阅读并确定' }).click();
  await enterBlock(page);
  await rounds(page, 2);
  await completePreQuestionnaires(page);
  await enterBlock(page);
  await beginWager(page);
  await page.getByRole('button', { name: '下注在 A', exact: true }).click();
  await setConfidence(page);
  await page.getByRole('button', { name: '确认初选', exact: true }).click();
  await page.getByRole('button', { name: /返回选择下注机器/ }).click();
  await page.getByRole('button', { name: '下注在 B', exact: true }).click();
  await page.getByRole('button', { name: '拉动机器 B 开奖', exact: true }).click();
  await expect(page.locator('#step-label')).toHaveText('本轮完成');
  await nextRound(page);
  await rounds(page, 2);
  await completePostQuestionnaires(page);
  await expect(page.getByRole('heading', { name: '感谢完成本次任务' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '感谢完成本次任务' })).toBeVisible();
  const data = await page.evaluate(async () => (await fetch('/api/export')).json());
  expect(data.completed).toBe(true);
  expect(data.feedbacks).toHaveLength(3);
  expect(new Set(data.events.map((event: { event_id: string }) => event.event_id)).size).toBe(
    data.events.length,
  );
  expect(
    data.feedbacks.find((f: { trial_id: string }) => f.trial_id === 'formal-trial-0')
      .advice_evaluation.advice_exposed,
  ).toBe(true);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /下载全部记录/ }).click();
  await (await download).saveAs(`artifacts/collection-tests/campus-required-advice.json`);
  expect(errors).toEqual([]);
});
