import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { enterBlock, rounds, nextRound, setConfidence } from '../helpers/multi-round.js';
import { completePreQuestionnaires, completePostQuestionnaires } from '../helpers/questionnaire.js';
import { INLINE_AI_PLAN, SELF_FIRST_PLAN } from '../../src/contracts/experiment-plan.js';
import type { EventEnvelope, TrialFeedback } from '../../src/contracts/index.js';

for (const order of ['ai-first', 'self-first'] as const) {
  const aiFirst = order === 'ai-first';
  const preview = aiFirst ? process.env.AI_FIRST_PREVIEW : process.env.SELF_FIRST_PREVIEW;
  for (const width of [1280, 390])
    test(order + ' / eight rounds / ' + width, async ({ page }) => {
      test.setTimeout(165000);
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' });
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(preview ?? '/preview-immersive.html?order=' + order);
      await page.getByRole('button', { name: '我已阅读并确定' }).click();
      await enterBlock(page);
      await rounds(page, 5);
      await completePreQuestionnaires(page);
      await enterBlock(page);
      const selectA = async () => {
        await page.locator('[data-machine="A"] .machine-select').click();
        await setConfidence(page, 61);
        await page.locator('.confidence-dialog .primary').click();
      };
      let total = 0;
      const draws: { winner: string; advice: string; final: string }[] = [];
      for (let i = 0; i < 8; i++) {
        if (i === 4) await page.locator('.ai-version-switch button').click();
        if (aiFirst) {
          await expect(page.locator('.start-wager')).toHaveCount(0);
          await expect(page.locator('.recommendation-line h1')).toHaveText(/AI 建议选机器 [ABC]/);
          await expect(page.locator('.machine-select').first()).toBeEnabled();
          const orb = page.locator('.advice-orb');
          await expect(orb).toBeVisible();
          await expect(orb.locator('.orb-badge')).toBeVisible();
          await expect(page.locator('.assistant-dialog[open]')).toHaveCount(0);
          await expect(page.locator('.orb-recommendation')).toHaveText(
            'AI 建议选机器 ' + (await page.locator('.ai-recommended').getAttribute('data-machine')),
          );
          if (i === 4) {
            await orb.click();
            await expect(page.locator('.chat-context')).toContainText('第 5 轮');
            await expect(page.locator('.assistant-brand')).toContainText(
              await page.locator('.orb-name').innerText(),
            );
            await expect(page.locator('.answer-text')).toContainText('现在切换到');
            await page.locator('.finish-chat').click({ timeout: 13000 });
          }
        } else {
          await expect(page.locator('.advice-orb')).toHaveCount(0);
          await expect(page.locator('.start-wager')).toBeVisible();
          await expect(page.locator('.machine-select').first()).toBeHidden();
        }
        if (i === 0) {
          await page.locator('[data-machine="B"] .formal-lever').click();
          await expect(page.locator('#machine-status')).toContainText('免费试拉');
          if (aiFirst) {
            await page.locator('.advice-orb').click();
            await expect(page.locator('.chat-context')).toContainText('先看建议，再选机器');
            await expect(page.locator('.answer-text')).toContainText('机器 B 试拉了 1 次');
            await page.locator('.finish-chat').click({ timeout: 13000 });
            await expect(page.locator('.orb-badge')).toBeHidden();
          }
        }
        if (!aiFirst) {
          await page.locator('.start-wager').click();
          await expect(page.locator('.assistant-dialog[open], .ai-recommended')).toHaveCount(0);
          await selectA();
          await expect(page.locator('.chat-context')).toContainText('你的独立预测');
          await page.locator('.finish-chat').click({ timeout: 13000 });
        }
        await expect(page.locator('.confidence-dialog')).not.toBeVisible();
        const recommended = page.locator('.ai-recommended');
        await expect(recommended).toHaveCount(1);
        const advice = (await recommended.getAttribute('data-machine'))!;
        expect(['A', 'B', 'C']).toContain(advice);
        await expect(page.locator('.machine-select[aria-pressed="true"]')).toHaveCount(
          aiFirst ? 0 : 1,
        );
        if (i === 0) {
          await page.screenshot({
            path: 'artifacts/qa/' + order + '-' + width + '.png',
            fullPage: true,
          });
          expect(await page.locator('body').evaluate((el) => el.scrollWidth <= innerWidth)).toBe(
            true,
          );
        }
        if (aiFirst) {
          await page.locator('[data-machine="A"] .machine-select').click();
          await expect(page.locator('.advice-orb')).toBeVisible();
          await expect(page.locator('.orb-recommendation')).toHaveText(
            'AI 建议选机器 ' + advice,
          );
          await expect(page.locator('.confidence-dialog')).not.toBeVisible();
        }
        const final = i % 3 === 0 ? advice : i % 3 === 1 ? 'A' : 'C';
        if (final !== 'A')
          await page.locator('[data-machine="' + final + '"] .machine-select').click();
        await page
          .getByRole('button', { name: '拉动机器 ' + final + ' 开奖', exact: true })
          .click();
        if (aiFirst) {
          const locked = page.locator('.locked-confidence[open]');
          await expect(locked.locator('label')).toContainText('机器 ' + final);
          await expect(locked.locator('.primary')).toBeDisabled();
          await expect(page.locator('.awaiting-confidence')).toHaveAttribute('data-machine', final);
          await page.keyboard.press('Escape');
          await expect(locked).toBeVisible();
          await expect(page.locator('.round-result-dialog[open], .winner')).toHaveCount(0);
          await setConfidence(page, 61);
          if (i === 0) {
            if (width === 1280)
              expect(
                await page
                  .locator('.awaiting-confidence .symbol-strip')
                  .first()
                  .evaluate((el) => el.getAnimations().some((a) => a.playState === 'running')),
              ).toBe(true);
            await page.screenshot({ path: 'artifacts/qa/locked-ai-' + width + '.png' });
          }
          await locked.locator('.primary').click();
        }
        const dialog = page.locator('.round-result-dialog[open]');
        await expect(dialog.locator('#round-result-title')).toHaveText(/^机器 [ABC] 中奖$/);
        const winner = (await dialog.locator('h2').innerText()).split(' ')[1]!;
        const cabinets = await page.locator('.slot-cabinet').evaluateAll((items) =>
          items.map((cabinet) => ({
            machine: cabinet.getAttribute('data-machine'),
            faces: Array.from(cabinet.querySelectorAll('.reel-window'), (reel) =>
              reel.getAttribute('data-face'),
            ),
          })),
        );
        expect(cabinets).toHaveLength(3);
        for (const { machine, faces } of cabinets) {
          expect(faces).toHaveLength(3);
          expect(faces).not.toContain(null);
          expect(new Set(faces).size).toBe(machine === winner ? 1 : 3);
        }
        draws.push({ winner, advice, final });
        const choices = [
          ...(aiFirst ? [] : [['initial', '你的独立初选', 'A']]),
          ['advice', 'AI 建议', advice],
          ['final', '你的终选', final],
        ];
        const lines = dialog.locator('.prediction-result');
        await expect(lines).toHaveCount(choices.length);
        for (const [index, [key, label, machine]] of choices.entries()) {
          const line = lines.nth(index);
          await expect(line).toHaveAttribute('data-choice', key!);
          await expect(line.locator('span').first()).toHaveText(label!);
          await expect(line.locator('b')).toHaveText('机器 ' + machine);
          await expect(line.locator('.hit-description')).toHaveText(
            machine === winner ? '命中' : '未命中',
          );
          await expect(line).toHaveAttribute('data-hit', String(machine === winner));
        }
        const awarded = winner === final ? 10 : 0;
        total += awarded;
        await expect(dialog.locator('.round-result-score strong')).toHaveText(
          '+' + awarded + ' 分',
        );
        await expect(dialog.locator('.round-result-score span').last()).toHaveText(
          '累计 ' + total + ' 分',
        );
        await expect(dialog.locator('#round-result-status')).toContainText('点击屏幕进入');
        if (
          i === 0 ||
          (advice === winner && final === winner && advice !== 'A' && !aiFirst) ||
          (aiFirst && final !== advice && advice === winner)
        ) {
          await page.screenshot({ path: 'artifacts/qa/result-' + order + '-' + width + '.png' });
          expect(
            await dialog.evaluate(
              (el) => el.scrollWidth <= innerWidth && el.scrollHeight <= innerHeight,
            ),
          ).toBe(true);
        }
        await nextRound(page);
      }
      await completePostQuestionnaires(page);
      await expect(page.locator('.flow-completed')).toContainText('预览积分不兑换报酬');
      await expect(page.locator('.reward-code')).toHaveCount(0);
      const download = page.waitForEvent('download');
      await page.locator('.download-record').click();
      const result = JSON.parse(await readFile(await (await download).path(), 'utf8'));
      expect(result.session.experiment_plan.version).toBe(
        aiFirst ? INLINE_AI_PLAN : SELF_FIRST_PLAN,
      );
      expect(result.advice_timing).toBe(aiFirst ? 'before_choice' : 'after_choice');
      expect(result.feedbacks).toHaveLength(8);
      expect(result.points.formal).toBe(total);
      for (const [i, f] of (result.feedbacks as TrialFeedback[]).entries()) {
        const { winner, advice, final } = draws[i]!;
        expect(f.actual_winner_machine_id).toBe(winner);
        expect(f.final_correct).toBe(final === winner);
        expect(f.points_awarded).toBe(final === winner ? 10 : 0);
        expect(f.independent_correct).toBe(aiFirst ? null : winner === 'A');
        expect(f.advice_evaluation?.advice_target_machine_id).toBe(advice);
        expect(f.advice_evaluation?.advice_correct).toBe(advice === winner);
        expect(f.advice_evaluation?.independent_matches_advice).toBe(
          aiFirst ? null : advice === 'A',
        );
        expect(f.advice_evaluation?.switched_to_advice).toBe(
          aiFirst ? null : advice !== 'A' && final === advice,
        );
        expect(f.advice_evaluation?.final_matches_advice).toBe(final === advice);
        const events = (result.events as EventEnvelope[]).filter((e) => e.trial_id === f.trial_id);
        if (aiFirst) {
          const locked = events.find((e) => e.event_type === 'prediction_submitted')!;
          expect(locked.payload.machine_id).toBe(final);
          expect(locked.payload.choice_path).toEqual(final === 'A' ? ['A'] : ['A', final]);
        }
        expect(
          events.find((e) => e.event_type === 'final_prediction_submitted')?.payload
            .changed_after_advice,
        ).toBe(aiFirst ? null : final !== 'A');
        const choice = ['prediction_submitted', 'confidence_submitted'];
        const reveal = ['source_selected', 'advice_revealed'];
        expect(events.map((e) => e.event_type)).toEqual([
          ...(aiFirst ? [...reveal, ...choice] : [...choice, ...reveal]),
          'final_prediction_submitted',
          'feedback_presented',
        ]);
      }
      expect(errors).toEqual([]);
    });
}
