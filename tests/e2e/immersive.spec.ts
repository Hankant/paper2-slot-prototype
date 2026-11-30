import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { completePreQuestionnaires, completePostQuestionnaires } from '../helpers/questionnaire.js';
import {
  AI_VERSIONS,
  AI_VERSION_ROUNDS,
  PAIRED_AI_FORMAL_ROUNDS,
} from '../../src/domain/ai-versions.js';
import {
  beginWager,
  enterBlock,
  rounds,
  nextRound,
  selfRound,
  setConfidence,
} from '../helpers/multi-round.js';

async function entry(page: Page) {
  await page.getByRole('button', { name: '我已阅读并确定' }).click();
}
for (const width of [1280, 390])
  test(`continuous practice and complete questionnaire flow ${width}`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/preview-immersive.html');
    await expect(page.locator('.consent-details')).not.toHaveAttribute('open', '');
    await expect(page.locator('.consent-sections')).toBeHidden();
    await entry(page);
    await page.screenshot({ path: `artifacts/qa/gate-practice-${width}.png`, fullPage: true });
    await enterBlock(page);
    await expect(page.locator('.machine-lever')).toHaveCount(3);
    await expect(page.locator('#pull-count')).toBeHidden();
    await expect(page.locator('.machine-history')).toHaveCount(0);
    expect(await page.locator('body').evaluate((e) => e.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `artifacts/qa/continuous-main-${width}.png`, fullPage: true });
    await rounds(page, 5);
    await completePreQuestionnaires(page);
    await page.screenshot({ path: `artifacts/qa/gate-formal-${width}.png`, fullPage: true });
    await enterBlock(page);
    await expect(page.locator('.round-counter').first()).toContainText('/ 08');
    const humanReference = page.locator('.human-performance-reference');
    await expect(humanReference).toContainText('人类参考命中率');
    await expect(humanReference.locator('b')).toHaveText('46%');
    await expect(humanReference).toContainText(
      '在我们之前的实验中，人类参与者的平均命中率为 46%。',
    );
    expect(
      parseFloat(await humanReference.locator('b').evaluate((el) => getComputedStyle(el).fontSize)),
    ).toBeGreaterThanOrEqual(27);
    await page.screenshot({ path: `artifacts/qa/multi-formal-${width}.png`, fullPage: true });
    let total = 0;
    let capturedReward = false;
    const observedFreeHits: boolean[] = [];
    const aiRate = page.locator('.ai-performance-reference b');
    const aiReference = page.locator('.ai-performance-reference small');
    const aiSwitch = page.locator('.ai-version-switch');
    const stack = page.locator('.formal-score-card .score-chip-stack');
    const balance = page.locator('.formal-chip-balance');
    const fullness = stack.locator('.chip-stack-percent');
    const expectChips = async (count: number) => {
      await expect(balance).toHaveText(`剩余筹码 ${count} 枚`);
      await expect(fullness).toHaveText(`${Math.round((100 * count) / PAIRED_AI_FORMAL_ROUNDS)}%`);
    };
    await expect(stack.locator('.chip-stack-layer:not(.chip-stack-fill) i')).toHaveCount(3);
    await expect(page.locator('.wager-chip-tray')).toHaveCount(0);
    await expect(aiRate).toHaveCSS('font-weight', '750');
    const humanRate = humanReference.locator('b');
    await expect(aiRate).toHaveCSS(
      'font-size',
      await humanRate.evaluate((el) => getComputedStyle(el).fontSize),
    );
    const aiCard = page.locator('.ai-performance-reference');
    await expect(aiCard).toHaveCSS('background-color', 'rgb(231, 238, 226)');
    await expect(aiCard).toHaveCSS('border-top-width', '1px');
    const assignedVersions = new Map<number, string>();
    for (let i = 0; i < PAIRED_AI_FORMAL_ROUNDS; i++) {
      await expect(page.locator('.round-counter').first()).toContainText(
        new RegExp(`${String(i + 1).padStart(2, '0')}\\s*/\\s*08`),
      );
      const referenceText = await aiReference.innerText();
      const aiVersion = AI_VERSIONS.find(({ label }) => referenceText.startsWith(label + ' ·'))!;
      expect(aiVersion).toBeDefined();
      const segment = Math.floor(i / AI_VERSION_ROUNDS);
      if (i % AI_VERSION_ROUNDS === 0) assignedVersions.set(segment, aiVersion.id);
      else expect(aiVersion.id).toBe(assignedVersions.get(segment));
      const switching = i > 0 && i % AI_VERSION_ROUNDS === 0;
      if (switching) {
        await expect(aiSwitch).toBeVisible();
        await expect(aiSwitch).toContainText('AI 助手已切换');
        await expect(aiSwitch.locator('strong')).toHaveText(aiVersion.label);
        await expect(aiSwitch).toContainText(`设定命中率 ${aiVersion.percent}%`);
        await page.keyboard.press('Escape');
        if (width === 390) await page.waitForTimeout(3300);
        await expect(aiSwitch).toBeVisible();
        await aiSwitch.getByRole('button', { name: '确认', exact: true }).click();
        await expect(aiSwitch).toHaveCount(0);
      } else await expect(aiSwitch).toHaveCount(0);
      await expectChips(PAIRED_AI_FORMAL_ROUNDS - i);
      await expect(aiRate).toHaveText(`${aiVersion.percent}%`);
      await expect(page.locator('.ai-performance-reference small')).toHaveText(
        `${aiVersion.label} · 本版本第 ${(i % AI_VERSION_ROUNDS) + 1} / 4 轮`,
      );
      await expect(page.locator('.questionnaire-overlay')).toHaveCount(0);
      await expect(page.locator('.score-number')).toHaveText(String(total));
      if (i === 0) {
        const startWager = page.getByRole('button', { name: '开始下注', exact: true });
        const betButtons = page.getByRole('button', { name: /^下注在 [ABC]$/ });
        await expect(startWager).toBeEnabled();
        const freePullPanel = page.getByRole('region', { name: '免费试拉' });
        await expect(freePullPanel).toContainText('试拉中奖也不计积分');
        await expect(freePullPanel.getByRole('button')).toHaveCount(0);
        const freePullBounds = (await freePullPanel.boundingBox())!;
        const cabinetsBounds = (await page.locator('.machine-grid').boundingBox())!;
        const startBounds = (await startWager.boundingBox())!;
        expect(freePullBounds.y + freePullBounds.height).toBeLessThan(cabinetsBounds.y);
        expect(startBounds.y).toBeGreaterThan(cabinetsBounds.y + cabinetsBounds.height);
        await expect(betButtons).toHaveCount(0);
        await expect(page.locator('.machine-select[hidden]')).toHaveCount(3);
        await expect(startWager).toHaveCSS('animation-name', 'none');
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await expect(startWager).toHaveCSS('animation-name', 'wager-entry-nudge');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const freeLever = page.getByRole('button', { name: '拉动机器 A 开奖', exact: true });
        for (let count = 1; count <= 6; count++) {
          await freeLever.click();
          const status = page.locator('#machine-status');
          await expect(status).toHaveText(/^机器 A · (中奖了|未中奖) · 免费试拉$/);
          observedFreeHits.push((await status.innerText()).includes('中奖了'));
          await expect(page.locator('[data-machine="A"] [data-pull-count]')).toHaveText(
            String(count),
          );
          await expect(page.locator('[data-machine="A"] [data-win-count]')).toHaveText(
            String(observedFreeHits.filter(Boolean).length),
          );
          await expect(page.locator('[data-machine="B"] [data-pull-count]')).toHaveText('0');
          await expect(page.locator('.machine-history')).toHaveCount(0);
          await expect(freeLever).toBeEnabled();
        }
        await expect(page.locator('.score-number')).toHaveText('0');
        await expectChips(PAIRED_AI_FORMAL_ROUNDS);
        await expect(page.locator('.round-counter').first()).toContainText(/01\s*\/\s*08/);
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect(betButtons).toHaveCount(0);
        await beginWager(page);
        await expect(startWager).toBeHidden();
        await expect(betButtons).toHaveCount(3);
        for (const button of await betButtons.all()) await expect(button).toBeEnabled();
        await expectChips(PAIRED_AI_FORMAL_ROUNDS);
        await expect(page.locator('.cabinet-header h2 + .wager-placement')).toHaveCount(3);
        await expect(page.locator('.wager-placement .wager-chip:visible')).toHaveCount(0);
        await expect(page.locator('.machine-history')).toHaveCount(0);
        const earlyLever = page.getByRole('button', { name: '拉动机器 A 开奖', exact: true });
        await earlyLever.scrollIntoViewIfNeeded();
        const earlyBox = await earlyLever.boundingBox();
        if (!earlyBox) throw new Error('拉杆不可见');
        await page.mouse.click(earlyBox.x + earlyBox.width / 2, earlyBox.y + earlyBox.height / 2);
        await expect(page.locator('.formal-lever-toast')).toHaveClass(/visible/);
        await expect(page.locator('.formal-lever-toast')).toHaveText(/请先点机柜上的下注按钮/);
        await expect(earlyLever).toBeDisabled();
        if (width === 1280) await page.emulateMedia({ reducedMotion: 'no-preference' });
        await beginWager(page);
        await page.getByRole('button', { name: '下注在 A', exact: true }).click();
        if (width === 1280) await expect(page.locator('.wager-chip-flight')).toBeVisible();
        await expectChips(PAIRED_AI_FORMAL_ROUNDS - 1);
        await expect(page.locator('[data-wager-machine="A"] .wager-chip')).toBeVisible();
        await expect(page.locator('[data-wager-machine="A"] .wager-chip')).toHaveText('1');
        await setConfidence(page);
        await expect(page.locator('.ai-choice-label:visible')).toHaveCount(0);
        await page.getByRole('button', { name: '确认初选', exact: true }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expect(page.getByRole('dialog', { name: aiVersion.label + '对话' })).toBeVisible();
        await expect(page.getByRole('region', { name: '你的试拉记录' })).toHaveCount(0);
        await page.getByRole('button', { name: '收起对话', exact: true }).click();
        await expect(
          page.getByRole('button', { name: '拉动机器 C 开奖', exact: true }),
        ).toBeDisabled();
        await page.getByRole('button', { name: '继续显示 AI 建议', exact: true }).click();
        const resume = page.getByRole('button', { name: '继续读取同一回答', exact: true });
        await expect(resume).toBeVisible();
        await resume.click();
        const answer = page.locator('.answer-text').first();
        await expect(answer).toContainText(`设定命中率为 ${aiVersion.percent}%`);
        await expect(answer).toContainText('每个版本各 4 轮，正式任务共 8 轮');
        await expect(answer).toContainText(
          '机器 A 试拉了 6 次，中了 ' + observedFreeHits.filter(Boolean).length + ' 次',
        );
        await expect(answer).toContainText('机器 B 还没试过；机器 C 还没试过');
        await expect(answer).toHaveText(/试拉记录[\s\S]*建议选择机器 [ABC]/);
        await page.getByRole('button', { name: /返回选择下注机器/ }).click();
        await expect(page.locator('.ai-choice-label:visible')).toHaveText('AI 建议');
        const player = page.locator('.player-choice-label:visible');
        const pickA = page.getByRole('button', { name: '下注在 A', exact: true });
        const pickB = page.getByRole('button', { name: '下注在 B', exact: true });
        const pickC = page.getByRole('button', { name: '下注在 C', exact: true });
        const lever = page.getByRole('button', { name: '拉动机器 C 开奖', exact: true });
        await expect(player).toHaveText('你的选择');
        await expect(pickA).toHaveAttribute('aria-pressed', 'true');
        await expect(lever).toBeDisabled();
        const firstChoice = await page.locator('.ai-recommended').getAttribute('data-machine');
        await pickB.click();
        await expect(page.locator('[data-machine="B"] .player-choice-label')).toBeVisible();
        await pickA.click();
        await expect(page.locator('[data-machine="A"] .player-choice-label')).toBeVisible();
        await lever.dispatchEvent('click');
        await expect(page.locator('.formal-lever-toast')).toHaveText(/先点「下注在 C」/);
        await expect(player).toHaveText('你的选择');
        await pickC.click();
        await expect(pickC).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('[data-wager-machine="A"] .wager-chip')).toBeHidden();
        await expect(page.locator('[data-wager-machine="C"] .wager-chip')).toBeVisible();
        await expect(page.locator('[data-machine="C"] .player-choice-label')).toHaveText(
          '你的选择',
        );
        await expect(page.locator('.ai-recommended')).toHaveAttribute('data-machine', firstChoice!);
        await expect(lever).toBeEnabled();
        if (width === 1280) {
          await lever.scrollIntoViewIfNeeded();
          const box = await lever.boundingBox();
          if (!box) throw new Error('正式拉杆不可见');
          const x = box.x + box.width / 2;
          const y = box.y + box.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x, y + 34, { steps: 5 });
          const otherReels = page.locator(
            '[data-machine="A"] .symbol-strip, [data-machine="B"] .symbol-strip',
          );
          const before = await otherReels.evaluateAll((strips) =>
            strips.map((strip) => strip.innerHTML),
          );
          await page.mouse.up();
          const selectedReels = page.locator('[data-machine="C"] .symbol-strip');
          await expect
            .poll(() =>
              selectedReels.evaluateAll(
                (strips) =>
                  strips.filter((strip) =>
                    strip.getAnimations().some((animation) => animation.playState === 'running'),
                  ).length,
              ),
            )
            .toBe(3);
          expect(
            await otherReels.evaluateAll((strips) =>
              strips.map((strip) => strip.getAnimations().length),
            ),
          ).toEqual([0, 0, 0, 0, 0, 0]);
          expect(
            await otherReels.evaluateAll((strips) => strips.map((strip) => strip.innerHTML)),
          ).toEqual(before);
          const hasVisibleIcons = () =>
            selectedReels.evaluateAll((strips) =>
              strips.every((strip) => {
                const viewport = strip.parentElement!.getBoundingClientRect();
                return [...strip.querySelectorAll('svg')].some((icon) => {
                  const box = icon.getBoundingClientRect();
                  return box.bottom > viewport.top && box.top < viewport.bottom;
                });
              }),
            );
          for (let sample = 0; sample < 8; sample++) {
            expect(await hasVisibleIcons()).toBe(true);
            await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 95)));
          }
        } else await lever.click();
        await expect(page.locator('#step-label')).toHaveText('本轮完成');
        await expect(page.locator('[data-machine="C"] .player-choice-label')).toHaveText(
          '你的最终选择',
        );
        await expect(page.locator('#round-result-title')).toHaveText(
          /^(你和 AI 都中了|AI 中了，你没中|你中了，AI 没中|你和 AI 都没中)$/,
        );
        if (width === 1280) await page.emulateMedia({ reducedMotion: 'reduce' });
      } else if (switching) {
        await selfRound(page, async () => {
          await expect(page.getByRole('dialog', { name: aiVersion.label + '对话' })).toBeVisible();
          await expect(page.locator('.answer-text').first()).toContainText(
            `现在切换到 ${aiVersion.label}，这个版本的设定命中率为 ${aiVersion.percent}%`,
          );
        });
      } else await selfRound(page);
      const reward = page.locator('.round-result-dialog[open] .round-result-score');
      await expect(reward).toBeVisible();
      await expectChips(PAIRED_AI_FORMAL_ROUNDS - i - 1);
      const awarded = Number((await reward.locator('strong').innerText()).match(/\+(\d+)/)?.[1]);
      expect([0, 10]).toContain(awarded);
      total += awarded;
      await expect(page.locator('.score-number')).toHaveText(String(total));
      if (awarded > 0 && !capturedReward) {
        await page.screenshot({ path: `artifacts/qa/reward-${width}.png` });
        capturedReward = true;
      }
      await nextRound(page);
    }
    expect(new Set(assignedVersions.values()).size).toBe(2);
    await completePostQuestionnaires(page);
    await expect(page.getByRole('heading', { name: '感谢完成本次任务' })).toBeVisible();
    await expect(page.getByText(/既往人类平均命中率（46%）是预先设定的实验参照值/)).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /下载全部记录/ }).click();
    const file = await (await download).path();
    const data = JSON.parse(await readFile(file!, 'utf8'));
    expect(data.feedbacks).toHaveLength(PAIRED_AI_FORMAL_ROUNDS);
    expect(
      data.feedbacks.filter(
        (feedback: { advice_evaluation: { advice_correct: boolean } }) =>
          feedback.advice_evaluation.advice_correct,
      ),
    ).toHaveLength(4);
    const checks = data.events.find(
      (e: { event_type: string; payload: { block_id?: string } }) =>
        e.event_type === 'questionnaire_block_submitted' && e.payload.block_id === 'post-checks-v2',
    );
    expect(checks.payload.item_order).toEqual(['POST_EDIT_RULE_V2']);
    expect(
      data.presentation_audit.filter(
        (entry: { type: string }) => entry.type === 'free_pull_result',
      ),
    ).toHaveLength(6);
    expect(
      data.events.filter(
        (e: { event_type: string }) => e.event_type === 'questionnaire_block_submitted',
      ),
    ).toHaveLength(8);
    expect(
      data.events.filter((e: { event_type: string }) => e.event_type === 'prediction_submitted'),
    ).toHaveLength(PAIRED_AI_FORMAL_ROUNDS);
    expect(data.events.at(-1).event_type).toBe('session_completion_requested');
    expect(
      data.feedbacks.every(
        (f: { advice_evaluation: { advice_exposed: boolean } }) =>
          f.advice_evaluation.advice_exposed,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
test('decline and refresh do not bypass consent', async ({ page }) => {
  await page.goto('/preview-immersive.html');
  await page.getByRole('button', { name: '不同意并退出', exact: true }).click();
  await expect(page.getByRole('heading', { name: '已退出本次体验。' })).toBeVisible();
  await page.getByRole('button', { name: '返回参与说明', exact: true }).click();
  await entry(page);
  await enterBlock(page);
  await page.reload();
  await expect(page.getByRole('button', { name: '我已阅读并确定' })).toBeVisible();
  await expect(page.locator('.consent-sections')).toBeHidden();
});
