import { test, expect } from '@playwright/test';
import { completePersonality } from '../helpers/questionnaire.js';

for (const width of [991, 390])
  test(`default preview introduces controls without mandatory pulls ${width}`, async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width, height: 956 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/preview-immersive.html');
    await page.getByRole('button', { name: '我已阅读并确定' }).click();
    await completePersonality(page);
    await expect(page.locator('.machine-lever')).toHaveCount(3);
    await expect(page.locator('#pull-count')).toBeHidden();
    const guide = page.getByRole('dialog');
    await expect(guide).toBeVisible();
    const back = guide.getByRole('button', { name: /上一步/ });
    await expect(back).toBeDisabled();
    await expect(guide.getByRole('button', { name: '跳过引导' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(guide).toBeVisible();
    const lever = guide.getByRole('button', { name: '试拉机器 A' });
    await expect(lever).toBeEnabled();
    await expect(lever).toHaveAttribute('data-pull-ready', '');
    if (width > 390) {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      const position = (await lever.boundingBox())!;
      await page.mouse.move(position.x + position.width / 2, position.y + 20);
      await page.mouse.down();
      await page.mouse.move(position.x + position.width / 2, position.y + 60, { steps: 8 });
      await expect(lever).toHaveCSS('--lever-pull', '38px');
      await page.mouse.up();
    } else {
      await lever.click();
    }
    await expect(page.locator('#result-A')).toHaveText('演示结束');
    await expect(lever).toBeEnabled();
    await expect(page.locator('[data-machine="A"] [data-pull-count]')).toHaveText('0');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await guide.locator('.practice-guide-next').click();
    await expect(lever).toBeHidden();
    await expect(guide.locator('#practice-guide-title')).toHaveText('看转轮结果');
    await back.click();
    await expect(guide.locator('#practice-guide-title')).toHaveText('拉杆怎么用');
    await expect(back).toBeDisabled();
    for (const title of [
      '拉杆怎么用',
      '看转轮结果',
      '下注才计入正式任务',
      '本轮信心',
      'AI 助手命中率',
      'AI 建议框',
      '确认你理解任务',
    ]) {
      await expect(guide.locator('#practice-guide-title')).toHaveText(title);
      await expect(guide.locator('.practice-guide-focus')).toBeVisible();
      if (title === '下注才计入正式任务') {
        const rules = guide.locator('#practice-guide-detail');
        await expect(rules).toHaveText('下注筹码且猜中才得分。免费试拉不计分。');
        const cabinets = (await page.locator('.room-machines').boundingBox())!;
        const wagerPreview = (await page.locator('.practice-wager-preview').boundingBox())!;
        expect(wagerPreview.y).toBeGreaterThan(cabinets.y + cabinets.height);
      }
      if (title === '本轮信心')
        await expect(guide.locator('#practice-guide-detail')).toHaveText(
          '本轮你对自己猜中概率的判断',
        );
      if (title === 'AI 助手命中率')
        await expect(guide.locator('#practice-guide-detail')).toHaveText(
          '这个百分比表示 AI 助手预测正确的设定比例。',
        );
      if (title === 'AI 建议框')
        await expect(guide.locator('#practice-guide-detail')).toHaveText(
          '此处为 AI 的建议弹窗，建议由中转站的 DeepSeek API 实时输出。可遵循 AI 建议或者坚持自己判断。',
        );
      if (title !== '确认你理解任务') await guide.locator('.practice-guide-next').click();
    }
    await expect(page.getByRole('slider', { name: '本轮信心滑条示意' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '确认初选' })).toBeDisabled();
    await expect(page.locator('.practice-ai-rate-preview b')).toHaveText('—');
    await expect(page.locator('.practice-continue')).toBeHidden();
    const sized = await page.locator('[data-machine="A"] .reel-windows').evaluate((grid) => {
      const windows = [...grid.querySelectorAll('.practice-reel-window')].map((e) =>
        e.getBoundingClientRect(),
      );
      return (
        windows.length === 3 &&
        windows.every((r) => r.width > 15 && r.height > 30) &&
        windows.reduce((sum, r) => sum + r.width, 0) > grid.getBoundingClientRect().width * 0.85
      );
    });
    expect(sized).toBe(true);
    await expect(page.getByText('近期开奖占比')).toHaveCount(0);
    await expect(page.getByText('人类参考命中率')).toHaveCount(0);
    expect(await page.locator('body').evaluate((e) => e.scrollWidth <= innerWidth)).toBe(true);
    for (const lever of await page.locator('.machine-lever').all()) {
      const box = await lever.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    await page.screenshot({
      path: `artifacts/qa/continuous-integrated-${width}.png`,
      fullPage: true,
    });
    await expect(page.locator('.machine-lever:disabled')).toHaveCount(3);
    await back.click();
    await expect(guide.locator('#practice-guide-title')).toHaveText('AI 建议框');
    await guide.locator('.practice-guide-next').click();
    await guide.getByRole('button', { name: /开始理解检验/ }).click();
    await expect(guide).toHaveCount(0);
    await expect(page.locator('[data-block-id="pre-comprehension"]')).toBeVisible();
    await expect(page.locator('[data-block-id="pre-prior-beliefs"]')).toHaveCount(0);
  });
