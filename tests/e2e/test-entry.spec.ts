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

  // Switch order in-place to AI-first (v13), staying at formal round 1: dialog auto-opens mandatorily.
  await page.locator('[data-switch-order="ai-first"]').click();
  await expect(page.locator('[data-switch-order="ai-first"]')).toHaveClass(/active/);
  await expect(page.locator('#test-step-select')).toHaveValue('trial:formal:0');
  await expect(page.getByRole('region', { name: '三台老虎机' })).toBeVisible();
  await expect(page.locator('.start-wager')).toHaveCount(0);
  await expect(page.locator('.assistant-dialog[open]')).toBeVisible();
  // Wait for initial analysis to finish, then close to dock back to the side orb.
  await page.locator('.finish-chat').click({ timeout: 13000 });
  await expect(page.locator('.assistant-dialog[open]')).toHaveCount(0);

  await expect(page.locator('.recommendation-line h1')).toHaveText(/AI 建议选机器 [ABC]/);
  await expect(page.locator('.orb-bubble')).toContainText('点击查看AI分析');
  await expect(page.locator('.advice-orb')).toBeVisible();
  // Desktop-pet speech tip pops out automatically shortly after docking.
  const petTip = page.locator('.orb-pet-tip');
  await expect(petTip).toBeVisible({ timeout: 4000 });
  await expect(petTip).toContainText(/试拉|正式轮|不一定对/);
  const sideLayout = await page.evaluate(() => {
    const line = document.querySelector('.recommendation-line')!.getBoundingClientRect();
    const orb = document.querySelector('.advice-orb')!;
    const orbRect = orb.getBoundingClientRect();
    const tip = document.querySelector('.orb-pet-tip')!;
    return {
      lineHeight: line.height,
      orbPosition: getComputedStyle(orb).position,
      onRightSide: orbRect.left > window.innerWidth * 0.5,
      tipPointerEvents: getComputedStyle(tip).pointerEvents,
    };
  });
  expect(sideLayout).toEqual({
    lineHeight: 0,
    orbPosition: 'fixed',
    onRightSide: true,
    tipPointerEvents: 'none',
  });
  await page.screenshot({ path: 'artifacts/qa/orb-side-1280.png', fullPage: false });

  // Clicking the orb hides the pet tip, reopens the dialog, and allows Escape to close on revisit.
  await page.locator('.advice-orb').click();
  await expect(petTip).toBeHidden();
  await expect(page.locator('.assistant-dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.assistant-dialog')).toBeHidden();

  // Jump straight to round 5 (version switch): dialog stays closed until switch confirmation, then auto-opens.
  await page.locator('[data-jump-step="trial:formal:4"]').click();
  await expect(page.locator('#test-step-select')).toHaveValue('trial:formal:4');
  await expect(page.getByText(/05\s*\/\s*08/)).toBeVisible();
  await expect(page.locator('.advice-orb')).toBeHidden();
  await page.locator('.ai-version-switch button').click();
  await expect(page.locator('.assistant-dialog[open]')).toBeVisible();
  await page.locator('.finish-chat').click({ timeout: 13000 });
  await expect(page.locator('.assistant-dialog[open]')).toHaveCount(0);
  await expect(page.locator('.advice-orb')).toBeVisible();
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

test('AI orb auto-opens mandatory analysis each round, then docks and preserves conversation and bet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/test.html?order=ai-first&step=trial:formal:0');
  await expect(page.locator('#test-dock-expand')).toBeVisible();

  const dialog = page.locator('.assistant-dialog[open]');
  await expect(dialog).toBeVisible();
  const machine = await page.locator('.ai-recommended').getAttribute('data-machine');
  await expect(dialog.locator('.answer-text')).toContainText('机器 ' + machine);
  await dialog.locator('[data-question="explain"]').click();
  await dialog.locator('.send-chat').click();
  await expect(dialog.locator('.answer-text')).toHaveCount(2);
  await dialog.locator('.finish-chat').click({ timeout: 13000 });
  await expect(dialog).toHaveCount(0);

  const orb = page.locator('.advice-orb');
  await expect(orb).toBeInViewport({ ratio: 1 });
  await expect(orb.locator('.orb-badge')).toBeHidden();
  await expect(page.locator('.orb-bubble')).toContainText('点击查看AI分析');
  await expect(page.locator('.orb-pet-tip')).toBeVisible({ timeout: 4000 });
  await page.screenshot({ path: 'artifacts/qa/orb-side-390.png', fullPage: false });

  await page.locator('[data-machine="B"] .machine-select').click();
  await expect(page.locator('.orb-pet-tip')).toContainText(/机器 B|不一定对/);
  await page.locator('.orb-bubble').click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.answer-text')).toHaveCount(2);
  await dialog.locator('.chat-close').click();
  await expect(page.locator('[data-machine="B"] .machine-select')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(orb).toHaveAccessibleName(new RegExp('机器 ' + machine));
});

test('dragging the AI orb leaves controls usable and never opens chat or places a bet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/test.html?order=ai-first&step=trial:formal:0');
  await expect(page.locator('.assistant-dialog[open]')).toBeVisible();
  // Escape cannot dismiss mandatory initial analysis before completion.
  await page.keyboard.press('Escape');
  await expect(page.locator('.assistant-dialog[open]')).toBeVisible();
  await page.locator('.finish-chat').click({ timeout: 13000 });

  const orb = page.locator('.advice-orb');
  await expect(orb).toBeVisible();
  const dragTo = async (x: number, y: number) => {
    const rect = (await orb.boundingBox())!;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 6 });
    await page.mouse.up();
    await expect(orb).toHaveClass(/detached/);
    await expect(page.locator('dialog[open], .machine-select[aria-pressed="true"]')).toHaveCount(0);
  };
  for (const selector of ['.machine-select', '.formal-lever']) {
    const button = page.locator('[data-machine="B"] ' + selector);
    const box = (await button.boundingBox())!;
    await dragTo(box.x + box.width / 2, box.y + box.height / 2);
    await button.click({ trial: true });
  }
  await dragTo(388, 510);
  await expect(orb).toBeInViewport({ ratio: 1 });
  const hit = () =>
    orb.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
  expect(await hit()).toBe(true);
  await orb.click();
  await expect(page.locator('.assistant-dialog[open]')).toBeVisible();
  expect(await hit()).toBe(false);
  await page.locator('.chat-close').click();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(orb).toBeInViewport({ ratio: 1 });
  await page.locator('.orb-bubble').click();
  await expect(page.locator('.assistant-dialog[open]')).toBeVisible();
});

test('AI pet pops an apologetic bubble on the next round when AI missed the previous round', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/test.html?order=ai-first&step=trial:formal:0');

  let observedApology = false;
  for (let round = 0; round < 4; round++) {
    const dialog = page.locator('.assistant-dialog[open]');
    await expect(dialog).toBeVisible();
    await dialog.locator('.finish-chat').click({ timeout: 13000 });
    await expect(dialog).toHaveCount(0);

    if (observedApology) {
      const tip = page.locator('.orb-pet-tip');
      await expect(tip).toBeVisible({ timeout: 3500 });
      await expect(tip).toHaveAttribute('data-tone', 'apology');
      await expect(tip).toContainText(/上一轮|错啦|翻车|猜错/);
      await expect(page.locator('.advice-orb')).toHaveAttribute('data-mood', 'shy');
      await page.screenshot({ path: 'artifacts/qa/orb-apology-1280.png', fullPage: false });
      break;
    }

    const aiMachine = (await page.locator('.ai-recommended').getAttribute('data-machine'))!;
    // Pick a different machine from AI so if AI misses we also cover the "you got it right" case.
    const pick = aiMachine === 'A' ? 'B' : 'A';
    await page.locator('[data-machine="' + pick + '"] .machine-select').click();
    await page.getByRole('button', { name: '拉动机器 ' + pick + ' 开奖', exact: true }).click();
    const locked = page.locator('.locked-confidence[open]');
    await expect(locked).toBeVisible();
    await locked.locator('#confidence').evaluate((el) => {
      const input = el as HTMLInputElement;
      input.value = '65';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await locked.locator('.primary').click();

    const resultDialog = page.locator('.round-result-dialog[open]');
    await expect(resultDialog).toBeVisible();
    await expect(resultDialog.locator('#round-result-status')).toContainText('点击屏幕进入');
    const aiHit = await resultDialog
      .locator('.prediction-result[data-choice="advice"]')
      .getAttribute('data-hit');
    if (aiHit === 'false') observedApology = true;
    await resultDialog.click({ position: { x: 12, y: 12 } });
    await expect(resultDialog).toHaveCount(0);
  }
  expect(observedApology).toBe(true);
});
