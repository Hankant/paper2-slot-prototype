import { test, expect } from '@playwright/test';
import {
  completeQuestionnaireBlock,
  completePreQuestionnaires,
  completePostQuestionnaires,
} from '../helpers/questionnaire.js';
import { enterBlock, rounds, selfRound, nextRound } from '../helpers/multi-round.js';

for (const width of [1280, 390])
  test(`formal rounds run continuously and post-task answers survive reload ${width}`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/collect.html');
    await page.getByLabel('参与码', { exact: true }).fill('PAPER2-TEST');
    await page.locator('input[value="remote"]').check();
    await page.getByRole('button', { name: /继续阅读知情同意/ }).click();
    await page.getByRole('button', { name: '我已阅读并确定' }).click();
    const mps = page.locator('[data-block-id="pre-mps"]');
    await expect(mps).toBeVisible();
    expect(await mps.locator('[data-item-id]').count()).toBe(16);
    await mps.locator('[data-item-id="MPS_DC1"] input[value="5"]').check();
    await page.reload();
    await expect(mps.locator('[data-item-id="MPS_DC1"] input[value="5"]')).toBeChecked();
    await page.screenshot({ path: `artifacts/qa/questionnaire-mps-${width}.png`, fullPage: true });
    await completeQuestionnaireBlock(page, 'pre-mps');
    await enterBlock(page);
    await rounds(page, 2);
    await completePreQuestionnaires(page);
    await enterBlock(page);
    await selfRound(page);
    await nextRound(page);
    await expect(page.locator('.round-counter').first()).toContainText(/02\s*\/\s*03/);
    await expect(page.locator('.questionnaire-overlay')).toHaveCount(0);
    await rounds(page, 2);
    const mid = page.locator('[data-block-id="mid-performance-beliefs"]');
    await expect(mid).toBeVisible();
    await expect(mid).toContainText('先前实验测得的人类平均命中率为 46%');
    await expect(mid.locator('[data-question-id="MID_ACC_SELF"]')).toHaveCount(0);
    const higher = mid.locator('[data-item-id="POST_SELF_HIGHER_PP"]');
    const lower = mid.locator('[data-item-id="POST_SELF_LOWER_PP"]');
    const choose = (value: string) =>
      mid.locator(`input[name="POST_SELF_VS_HUMAN_REFERENCE"][value="${value}"]`).check();
    await expect(higher).toBeHidden();
    await expect(lower).toBeHidden();
    await choose('higher');
    await expect(higher).toBeVisible();
    await higher.locator('input').fill('9');
    await choose('about_same');
    await expect(higher).toBeHidden();
    await expect(lower).toBeHidden();
    await choose('not_credible');
    await expect(higher).toBeHidden();
    await expect(lower).toBeHidden();
    const direction = width === 390 ? 'lower' : 'higher';
    const difference = direction === 'higher' ? higher : lower;
    await choose(direction);
    await expect(difference).toContainText('尚未作答');
    await expect(mid.locator('input[value="unable_to_estimate"]')).toHaveCount(0);
    const aiEstimate = mid.locator('input[type="range"][data-question-id="MID_ACC_AI"]');
    await aiEstimate.fill('70');
    await mid.locator('button[type="submit"]').click();
    await expect(difference.getByRole('alert')).toContainText('请完成这一题');
    await difference.locator('input').fill('12');
    await page.reload();
    await expect(difference.locator('input')).toHaveValue('12');
    await expect(aiEstimate).toHaveValue('70');
    await mid.locator('button[type="submit"]').click();
    await expect(mid).toHaveCount(0);
    for (let i = 0; i < 2; i++) {
      const block = page.locator('.questionnaire-overlay');
      await expect(block).toBeVisible();
      const id = await block.getAttribute('data-block-id');
      if (id === 'mid-flc') {
        expect(await block.locator('[data-item-id]').count()).toBe(7);
        await expect(block.locator('input[value="not_applicable"]')).toHaveCount(0);
        await expect(block).not.toContainText('没有这方面体验');
        for (const radio of await block.locator('input[type="radio"][value="4"]').all())
          await radio.check();
        await page.reload();
        await expect(block.locator('input[value="4"]:checked')).toHaveCount(7);
        await page.screenshot({
          path: `artifacts/qa/questionnaire-flc-${width}.png`,
          fullPage: true,
        });
        expect(await block.evaluate((e) => e.scrollWidth <= innerWidth)).toBe(true);
        await block.locator('button[type="submit"]').click();
        await expect(page.locator('[data-block-id="mid-flc"]')).toHaveCount(0);
      } else {
        expect(id).toBe('mid-regret');
        const order = await block
          .locator('[data-item-id]')
          .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-item-id')));
        await page.reload();
        await expect(block).toBeVisible();
        expect(
          await block
            .locator('[data-item-id]')
            .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-item-id'))),
        ).toEqual(order);
        await completeQuestionnaireBlock(page, 'mid-regret');
      }
    }
    await completePostQuestionnaires(page);
    await expect(page.getByRole('heading', { name: '感谢完成本次任务' })).toBeVisible();
    const data = await (await page.request.get('/api/export')).json();
    const events = data.events as Array<{
      event_type: string;
      payload: {
        block_id: string;
        position: string;
        item_order: string[];
        responses: Array<{ item_id: string; value: unknown; skipped: boolean }>;
      };
    }>;
    const qs = events.filter((e) => e.event_type === 'questionnaire_block_submitted');
    expect(qs.flatMap((e) => e.payload.responses)).toHaveLength(40);
    expect(qs.find((e) => e.payload.block_id === 'post-checks-v2')?.payload.item_order).toEqual([
      'POST_EDIT_RULE_V2',
    ]);
    expect(qs.map((e) => e.payload.position)).toEqual([
      'pre',
      'pre',
      'post',
      'post',
      'post',
      'post',
      'post',
      'post',
    ]);
    expect(events.indexOf(qs[2]!)).toBeGreaterThan(
      events.map((e) => e.event_type).lastIndexOf('feedback_presented'),
    );
    expect(
      qs
        .find((e) => e.payload.block_id === 'mid-flc')!
        .payload.responses.every((r) => r.value === 4 && r.skipped === false),
    ).toBe(true);
    expect(
      qs
        .find((e) => e.payload.block_id === 'mid-performance-beliefs')!
        .payload.responses.find((r) => r.item_id === 'MID_ACC_AI')!.value,
    ).toBe(70);
    const postAccuracy = qs.find((e) => e.payload.block_id === 'mid-performance-beliefs')!;
    expect(postAccuracy.payload.responses.slice(0, 3)).toMatchObject([
      { item_id: 'POST_SELF_VS_HUMAN_REFERENCE', value: direction, skipped: false },
      {
        item_id: 'POST_SELF_HIGHER_PP',
        value: direction === 'higher' ? 12 : null,
        skipped: direction !== 'higher',
      },
      {
        item_id: 'POST_SELF_LOWER_PP',
        value: direction === 'lower' ? 12 : null,
        skipped: direction !== 'lower',
      },
    ]);
    expect(data.completed).toBe(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: '感谢完成本次任务' })).toBeVisible();
    expect(errors).toEqual([]);
  });
