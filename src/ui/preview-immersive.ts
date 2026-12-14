import { winnerIndexForDraw } from '../domain/machine-outcomes.js';
import { AI_VERSION_ROUNDS, aiVersionById } from '../domain/ai-versions.js';
import { bindLeverPull, slotCabinet } from './atelier/slot-cabinet.js';
import { displayPredictions } from './atelier/round-result.js';
import { mountAdviceNotice } from './atelier/advice-notice.js';
import {
  INLINE_AI_PLAN,
  isOrderComparisonPlan,
  isBettingPlan,
  hasFreePulls,
  hasScheduledAiVersions,
  requiresAdvice,
  trialIds,
  type ChatService,
  type TrialFeedback,
} from '@contracts';
import { ImmersiveRun } from '../experiment/immersive-run.js';
import { ChatPanel } from './atelier/chat-panel.js';
import { symbol, spark } from './atelier/symbols.js';
import { requireElement } from './atelier/dom.js';

export const SCRIPTED_HUMAN_REFERENCE_RATE = 0.46;

export interface ImmersiveMountOptions {
  /** Footer left text (collect mode: no memory-only promises). */
  readonly footer?: string;
  /** Extra remote-save status line shown under the decision area. */
  readonly saveStatus?: string;
  readonly downloadName?: string;
  /** When provided, the download button uses this instead of local exportData. */
  readonly exportRemote?: () => Promise<unknown>;
  /** When provided, replaces plain reload for "new run" (e.g. logout first). */
  readonly onRestart?: () => Promise<void>;
  /** Render an already-persisted outcome immediately (completed/resumed render). */
  readonly completedFeedback?: TrialFeedback;
  /**
   * minimax (2026-09-23): fired right after `run.presentFeedback` finishes
   * for the current trial. The orchestrator uses this to advance to the
   * next trial / next block / completion. When omitted, the immersive UI
   * behaves as before (single-trial mode).
   */
  readonly onTrialCompleted?: (feedback: TrialFeedback) => Promise<void> | void;
}

const reelSymbols = ['cherry', 'lemon', 'bell'] as const;
type ReelSymbol = (typeof reelSymbols)[number];

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function outcomeText(feedback: TrialFeedback): string {
  const aiHit = feedback.advice_evaluation?.advice_correct ?? feedback.advice_actual_hit;
  if (aiHit === true) return feedback.final_correct ? '你和 AI 都中了' : 'AI 中了，你没中';
  if (aiHit === false) return feedback.final_correct ? '你中了，AI 没中' : '你和 AI 都没中';
  return feedback.final_correct ? '你中了' : '你没中';
}

function totalRewardText(run: ImmersiveRun, mainPoints = 0): string {
  const total = run.session.experiment_plan
    ? run.points(run.trial.block_kind === 'test')
    : run.practicePoints + mainPoints;
  const rate = run.trial.performance_reference.reward_per_point_cny;
  return rate === null || rate === 0 ? `${total} 积分` : `${total} 积分 · ¥${(total * rate).toFixed(2)}`;
}

export function mountImmersive(
  run: ImmersiveRun,
  service: ChatService,
  exportData: () => unknown,
  options: ImmersiveMountOptions = {},
): () => void {
  let disposed = false;
  const practice = run.trial.block_kind === 'test';
  const planVersion = run.session.experiment_plan?.version;
  const betting = isBettingPlan(planVersion);
  const freePullMode = !practice && hasFreePulls(planVersion);
  const requiredAdvice = !practice && requiresAdvice(planVersion);
  const aiFirst = !practice && run.trial.advice_timing === 'before_choice';
  const inlineAi = aiFirst && planVersion === INLINE_AI_PLAN;
  const comparisonPlan = !practice && isOrderComparisonPlan(planVersion);
  const firstStage = aiFirst ? 'source' : 'prediction';
  const usesFixedChips = hasScheduledAiVersions(planVersion);
  const humanReferenceRate = run.trial.performance_reference.human_average_hit_rate;
  const aiVersion =
    !practice && usesFixedChips
      ? aiVersionById(run.trial.performance_reference.ai_accuracy_tier)
      : undefined;
  const humanReferenceDescription =
    freePullMode && humanReferenceRate === SCRIPTED_HUMAN_REFERENCE_RATE
      ? comparisonPlan ? '供比较的设定值，与个人成绩分开。' : `在我们之前的实验中，人类参与者的平均命中率为 ${percent(humanReferenceRate)}。`
      : '本任务提供的人类预测参照。';
  const aiReferenceDescription = aiVersion
    ? `${aiVersion.label} · 本版本第 ${(run.trial.trial_index_in_block % AI_VERSION_ROUNDS) + 1} / ${AI_VERSION_ROUNDS} 轮`
    : 'AI 助手的建议预测正确的比例，不保证本轮建议正确。';
  let wagerStarted =
    !freePullMode ||
    run.stage !== firstStage ||
    !!run.source ||
    !!run.independent ||
    run.audit.some(
      (entry) =>
        entry.type === 'wager_started' &&
        (entry.data as { trial_id?: string } | null)?.trial_id === run.trialId,
    );
  const roundIndex = run.trial.trial_index_in_block;
  const showAiSwitch =
    aiVersion &&
    !wagerStarted &&
    roundIndex > 0 &&
    roundIndex % AI_VERSION_ROUNDS === 0 &&
    !run.audit.some(
      (entry) =>
        entry.type === 'ai_version_switch_acknowledged' &&
        (entry.data as { trial_id?: string } | null)?.trial_id === run.trialId,
    );
  const compact = !practice && (betting || planVersion === 'flow-mechanism-post-2026-11-19-v4');
  const root = requireElement(document, '#paper2-immersive-root');
  let selected =
    run.stage === 'prediction' ? run.independent : run.stage === 'final' ? run.final : '';
  let confidence: number | null = run.confidence ?? null;
  const choicePath: string[] = [];
  let pendingSpin: HTMLElement | null = null;
  let adviceNotice: ReturnType<typeof mountAdviceNotice> | undefined;
  let busy = false;
  let chat: ChatPanel | null = null;
  let scoreFrame = 0;
  let rewardAnimated = false;
  let adviceText = '';
  let toastTimer: number | undefined;
  let chipAnimation: Animation | undefined;
  const confirmedPoints = () =>
    run.session.experiment_plan
      ? Math.max(
          0,
          run.points(false) -
            (run.hasFeedback() ? 0 : (run.feedbacks.get(run.trialId)?.points_awarded ?? 0)),
        )
      : run.hasFeedback()
        ? (run.feedback?.points_awarded ?? 0)
        : 0;
  let displayedPoints = confirmedPoints();
  const stake = usesFixedChips ? 1 : 10;
  const chipMarkup = `<span class="wager-chip" aria-hidden="true">${stake}</span>`;
  const chipLayers = '<i></i><i></i><i></i>';
  const formalIdList =
    run.session.experiment_plan?.modules.flatMap((m) =>
      m.kind === 'trials' && m.block.block_kind === 'formal' ? trialIds(m.block) : [],
    ) ?? [];
  const formalIds = new Set(formalIdList);
  const currentFormalIndex = formalIdList.indexOf(run.trialId);
  const previousFormalId = currentFormalIndex > 0 ? formalIdList[currentFormalIndex - 1] : undefined;
  const previousFormalFeedback = previousFormalId ? run.feedbacks.get(previousFormalId) : undefined;
  const previousAiHit =
    previousFormalFeedback?.advice_evaluation?.advice_correct ??
    previousFormalFeedback?.advice_actual_hit;
  const previousOutcome =
    previousFormalFeedback && typeof previousAiHit === 'boolean'
      ? { aiHit: previousAiHit, humanHit: previousFormalFeedback.final_correct }
      : undefined;
  const chipBalance = () => {
    const settled = new Set(
      run.savedEvents().flatMap((event) =>
        event.event_type === 'feedback_presented' &&
        event.trial_id &&
        formalIds.has(event.trial_id)
          ? [event.trial_id]
          : [],
      ),
    );
    if (usesFixedChips) return formalIds.size - settled.size;
    let balance = formalIds.size * stake;
    for (const id of settled) {
      const result = run.feedbacks.get(id);
      if (result) balance += result.final_correct ? stake : -stake;
    }
    return balance;
  };
  const freeToPull = () => freePullMode && !inlineAi && !wagerStarted && run.stage === firstStage;
  const trialFreePull = () => freeToPull() ||
    (inlineAi && run.stage === 'prediction' && !selected && !run.independent);
  const get = <T extends HTMLElement>(selector: string): T => requireElement<T>(root, selector);
  const ensureChat = (): ChatPanel => {
    chat ??= new ChatPanel(run, service, renderControls, () => {
      if (inlineAi && run.canReviewAdvice) adviceNotice?.markDocked();
    });
    return chat;
  };
  root.innerHTML = `<div class="experience ${practice ? 'practice-experience' : 'formal-experience'}${comparisonPlan ? ' order-comparison' : ''}">
    <header class="topbar"><a class="wordmark" href="./index.html"><span class="brand-mark">p.</span> PREDICTION LAB</a><span class="demo-tag"><i></i>${
      // minimax (2026-09-23): swap the static "研究任务" badge for a
      // block-aware label so the participant can see which block they
      // are in without leaving the immersive UI.
      run.trial.block_kind === 'test' ? '试玩环节' : '正式环节'
    }</span><span class="round-counter">ROUND <b>${
      // minimax (2026-09-23): ROUND counter is now derived from the
      // block-scoped trial index; previously hard-coded to 01/01.
      String(run.trial.trial_index_in_block + 1).padStart(2, '0')
    }</b><span>/ ${String(run.trial.block_total_trials).padStart(2, '0')}</span></span>${
      run.trial.block_kind === 'test'
        ? '<span class="round-counter" data-block-excluded="true">不计正式成绩</span>'
        : ''
    }</header>
    <main>${practice ? '<div class="practice-persistent-banner" role="note"><strong>试玩环节</strong><span>仅用于熟悉操作 · 不计入正式成绩</span></div>' : ''}<div class="intro"><div><p class="eyebrow">观察 · 判断 · 选择</p><h1>这一轮，你看好哪一台？</h1><p class="intro-copy">${freeToPull() ? aiFirst ? '可以免费试拉。准备好后先看 AI 建议，再选机器并报告把握。' : comparisonPlan ? '可以免费试拉。准备好后先独立选机器并报告把握，再看 AI 建议。' : '先拉杆了解机器，准备好后开始本轮下注。' : freePullMode ? '根据你的试玩印象，选择你认为会中奖的机器。' : betting ? '参考你的试玩记录，选择你认为会中奖的机器。' : '预测本轮实际中奖的机器。近期开奖记录供你参考。'}</p></div><div class="round-note"><span>一次预测，三种可能。</span><span>最后的选择，由你决定。</span></div></div>
    <section class="source-performance-strip" aria-label="来源表现参考"><div class="human-performance-reference"><span>人类参考命中率</span><b>${percent(humanReferenceRate)}</b><small class="source-performance-explanation">${humanReferenceDescription}</small></div><div class="ai-performance-reference"><span>AI 助手命中率</span><b>${percent(run.trial.performance_reference.ai_hit_rate)}</b><small class="source-performance-explanation">${aiReferenceDescription}</small></div>${practice ? '' : `<p>预测正确 +${run.trial.performance_reference.points_per_correct} 积分</p>`}${freePullMode ? '' : `<small class="source-performance-note">${betting ? '机器下方保留你在试玩时亲自看到的结果。' : '命中率描述预测表现；机器下方的“近期开奖占比”描述开奖记录，不代表本轮一定会出现的结果。'}</small>`}</section>
    <ol class="progress">${aiFirst ? '<li data-stage="source"><span>01</span>AI 建议</li><li data-stage="prediction"><span>02</span>选择机器</li>' : `<li data-stage="prediction"><span>01</span>独立预测</li><li data-stage="source"><span>02</span>${requiredAdvice ? 'AI 建议' : '参考来源'}</li>`}<li data-stage="final"><span>03</span>最终判断</li><li data-stage="ready"><span>04</span>启动开奖</li></ol>
    ${freePullMode ? '<section class="free-pull-panel" aria-labelledby="free-pull-title" hidden><h2 id="free-pull-title">免费试拉</h2><p>可以拉动任意一台机器。试拉中奖也不计积分。</p></section>' : ''}
    <section class="machine-stage${freePullMode ? ' no-machine-history' : ''}" aria-label="三台老虎机"><div class="machine-grid"></div><div class="console-base"><span>THREE MACHINES. ONE OUTCOME.</span><span class="live-status"><i></i><span id="machine-status" aria-live="polite">${freeToPull() ? '可以自由拉杆' : '等待你的选择'}</span></span></div></section>
    ${freePullMode ? '<div class="wager-entry" hidden><button type="button" class="start-wager">开始下注 <span aria-hidden="true">→</span></button></div>' : ''}
    <section class="decision-area" aria-label="当前操作"><div class="decision-copy"><p class="eyebrow" id="step-label"></p><h2 id="step-title"></h2><p id="step-help"></p></div><div class="decision-controls"></div></section>
    <p class="experience-error" role="alert"></p><div class="result-card" hidden></div>
    ${options.saveStatus === undefined ? '' : `<p class="remote-save-status" role="status">${options.saveStatus}</p>`}
    </main><footer class="experience-footer"><span>${options.footer ?? '预测任务 · 本页内存保存，刷新清空'}</span><span>研究界面预览</span></footer></div>
    ${showAiSwitch ? `<dialog class="ai-version-switch" aria-labelledby="ai-switch-title"><span id="ai-switch-title">AI 助手已切换</span><strong>${aiVersion.label}</strong><p>设定命中率 ${aiVersion.percent}%</p><button type="button" class="primary" autofocus>确认</button></dialog>` : ''}
    ${requiredAdvice
      ? `<dialog class="confidence-dialog" aria-labelledby="confidence-question">
        <button type="button" class="confidence-close" aria-label="返回选择机器">×</button>
        <label id="confidence-question" for="confidence">你认为<strong>自己</strong>猜中的概率是多少？</label>
        <input id="confidence" type="range" min="0" max="100" value="${confidence ?? 50}" autofocus>
        <div class="confidence-actions"><output id="confidence-value" for="confidence">${confidence === null ? '未评估' : `${confidence}%`}</output><button type="button" class="primary">确认初选</button></div>
        <p class="confidence-dialog-error" role="alert"></p>
      </dialog>`
      : ''}
    ${requiredAdvice && options.onTrialCompleted
      ? `<dialog class="round-result-dialog" aria-labelledby="round-result-title" aria-describedby="round-result-status">
        <section class="round-result-panel${comparisonPlan ? ' separated-results' : ''}" tabindex="-1" autofocus>
        ${comparisonPlan ? `<div class="result-round">第 ${roundIndex + 1} / ${run.trial.block_total_trials} 轮</div>` : ''}
        <h2 id="round-result-title"></h2>
        ${comparisonPlan ? '<div class="result-predictions" id="result-predictions"></div>' : ''}
        <p class="round-result-score" hidden></p><p id="round-result-status" role="status"></p><p class="round-result-error" role="alert" hidden></p></section>
      </dialog>`
      : ''}`;
  const confidenceDialog = root.querySelector<HTMLDialogElement>('.confidence-dialog');
  const resultDialog = root.querySelector<HTMLDialogElement>('.round-result-dialog');
  if (resultDialog) {
    if (comparisonPlan) resultDialog.setAttribute('aria-describedby', 'result-predictions round-result-status');
    resultDialog.onclick = tapResult;
    resultDialog.onkeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      tapResult();
    };
    resultDialog.oncancel = (event) => {
      event.preventDefault();
      tapResult();
    };
  }
  if (confidenceDialog) {
    const slider = get<HTMLInputElement>('#confidence');
    const recordValue = () => {
      confidence = slider.valueAsNumber;
      get('#confidence-value').textContent = `${confidence}%`;
      updateAction();
    };
    slider.oninput = recordValue;
    slider.onpointerup = () => {
      if (confidence === null) recordValue();
    };
    const cancel = () => {
      if (busy || run.independent) return;
      confidenceDialog.close();
      selected = '';
      confidence = null;
      slider.value = '50';
      get('#confidence-value').textContent = '未评估';
      renderControls();
    };
    get<HTMLButtonElement>('.confidence-close').onclick = cancel;
    confidenceDialog.oncancel = (event) => {
      event.preventDefault();
      cancel();
    };
    const confirm = get<HTMLButtonElement>('.confidence-dialog .primary');
    if (comparisonPlan) {
      get('#confidence-question').textContent = '你认为刚选的机器本轮中奖的概率是多少？';
      if (!inlineAi) get('.start-wager').textContent = aiFirst ? '开始下注 · 先看 AI 建议 →' : '开始下注 · 先选机器 →';
    }
    if (inlineAi) {
      confidenceDialog.classList.add('locked-confidence');
      get('.confidence-close').hidden = true;
      get('#confidence-question').insertAdjacentHTML('beforebegin',
        '<p class="locked-caption" role="status">已锁定 · 转轮转动中</p>');
      get('#confidence').insertAdjacentHTML('afterend',
        '<div class="confidence-ends"><span>0% 肯定不会</span><span>100% 肯定会</span></div>');
      confirm.textContent = '提交并查看结果';
      confirm.onclick = () => void perform(finishLockedRound);
    } else if (aiFirst) {
      confirm.textContent = '确认选择';
      confirm.onclick = () => void perform(async () => {
        await run.predict(selected, confidence);
        confidenceDialog.close();
      });
    } else bindRequiredAdvice(confirm);
  }
  const aiSwitchNotice = root.querySelector<HTMLDialogElement>('.ai-version-switch');
  if (aiSwitchNotice) {
    aiSwitchNotice.oncancel = (event) => event.preventDefault();
    get<HTMLButtonElement>('.ai-version-switch button').onclick = () => {
      run.note('ai_version_switch_acknowledged', { version: aiVersion?.id });
      aiSwitchNotice.close();
      aiSwitchNotice.remove();
      if (inlineAi) void perform(presentRecommendation);
    };
    aiSwitchNotice.showModal();
  }
  const toast = document.createElement('div');
  toast.className = 'formal-lever-toast';
  toast.setAttribute('role', 'status');
  root.append(toast);
  const flyingChip = document.createElement('span');
  flyingChip.className = 'wager-chip wager-chip-flight';
  flyingChip.textContent = String(stake);
  flyingChip.hidden = true;
  flyingChip.setAttribute('aria-hidden', 'true');
  if (freePullMode) root.append(flyingChip);
  function showLeverHint(message: string): void {
    toast.textContent = message;
    toast.classList.add('visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 1800);
  }

  if (freePullMode && !inlineAi) {
    get<HTMLButtonElement>('.start-wager').onclick = () => {
      wagerStarted = true;
      run.note('wager_started', {
        free_pulls_so_far: run.audit.filter((record) => record.type === 'free_pull_result').length,
      });
      get('.intro-copy').textContent = aiFirst ? '请阅读 AI 建议，然后自己选一台机器。' : '根据你的试玩印象，选择你认为会中奖的机器。';
      renderControls();
      if (aiFirst) {
        void perform(showRequiredAdvice);
      } else get<HTMLButtonElement>('.machine-select').focus();
    };
  }

  const activeMachine = () => run.final || selected || (compact ? run.independent : '');
  const canSelectMachine = () =>
    !busy &&
    !freeToPull() &&
    !(inlineAi && run.independent) &&
    ((run.stage === 'prediction' && !run.independent) ||
      (run.stage === 'final' && !run.final && (!compact || freePullMode)));

  function placeChip(machine: string, previous: string): void {
    if (
      !freePullMode ||
      machine === previous ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    const placement = (id: string) => get(`[data-wager-machine="${id}"]`);
    const origin = previous ? placement(previous) : get('.wager-chip-stack');
    const coinPosition = (target: HTMLElement) => {
      const { x, y, width, height } = target.getBoundingClientRect();
      return `translate(${x + width / 2}px, ${y + height / 2}px) translate(-50%, -50%)`;
    };
    const destination = coinPosition(placement(machine));
    chipAnimation?.cancel();
    flyingChip.hidden = false;
    const animation = flyingChip.animate(
      [{ transform: coinPosition(origin) }, { transform: destination }],
      { duration: 380, easing: 'cubic-bezier(.25,.64,.32,1)' },
    );
    chipAnimation = animation;
    void animation.finished.then(
      () => {
        if (chipAnimation !== animation) return;
        flyingChip.hidden = true;
        chipAnimation = undefined;
        if (!disposed && run.stage === 'prediction') renderControls();
      },
      () => {},
    );
  }

  const canPull = (id: string) =>
    !busy &&
    (trialFreePull() ||
      (inlineAi && run.stage === 'prediction' && !run.independent && selected === id) ||
      (run.stage === 'final' &&
        (freePullMode ? activeMachine() === id : !run.final || run.final === id)) ||
      (run.stage === 'ready' && run.final === id));

  if (!practice) {
    const score = document.createElement('section');
    score.className = `score-counter formal-score-card${betting ? ' with-chip-stack' : ''}`;
    score.setAttribute('aria-label', `正式累计积分：${displayedPoints} 分`);
    score.innerHTML = `<div><span>正式累计积分</span><strong><b class="score-number">${displayedPoints}</b><small>分</small></strong></div>
      ${betting ? `<div class="score-chip-stack" role="group" aria-label="实验筹码">
        <span class="wager-chip-stack" aria-hidden="true"><span class="chip-stack-layer">${chipLayers}</span><span class="chip-stack-layer chip-stack-fill">${chipLayers}</span></span>
        <span class="score-chip-values"><span class="formal-chip-balance"></span><span class="chip-stack-percent"></span></span>
      </div>` : ''}
      <div class="score-rule">每轮预测正确<strong>+${run.trial.performance_reference.points_per_correct} 分</strong><span>试玩不计入</span></div>`;
    get('main').prepend(score);
    if (comparisonPlan) {
      get('.source-performance-strip > p').hidden = true;
      get('.intro h1').textContent = '哪台机器会中奖？';
    }
    if (inlineAi) {
      get('.experience').classList.add('immediate-advice');
      get('.wager-entry').remove();
      get('.progress').remove();
      adviceNotice = mountAdviceNotice(
        get('.intro'),
        run,
        () => {
          if (run.canReviewAdvice) ensureChat().open(true);
        },
        () => void perform(presentRecommendation),
        { previousOutcome },
      );
      if (run.advice && run.stage !== 'chat') paintRecommendation();
    }
    const reward = document.createElement('section');
    reward.className = 'reward-feedback';
    reward.hidden = true;
    reward.setAttribute('role', 'status');
    reward.setAttribute('aria-live', 'polite');
    get('.decision-area').before(reward);
  }
  const comparison = compact ? document.createElement('p') : null;
  if (comparison) {
    comparison.className = 'formal-outcome-comparison';
    comparison.setAttribute('role', 'status');
    comparison.hidden = true;
    get('.decision-area').before(comparison);
  }
  for (const machine of run.trial.machines) {
    const rate = run.trial.visible_history.find(
      (h) => h.machine_id === machine.machine_id,
    )?.observed_hit_rate;
    const cabinet = document.createElement('article');
    cabinet.className = 'slot-cabinet';
    cabinet.dataset.machine = machine.machine_id;
    const action = freePullMode ? '下注在' : '选择';
    const controls = `<button type="button" class="machine-select" aria-label="${freePullMode ? action : '选择机器'} ${machine.machine_id}" aria-pressed="false"><span>${action}</span><b>${machine.machine_id}</b></button>`;
    cabinet.innerHTML =
      '<div class="selection-marker">已选择</div>' +
      slotCabinet(machine.machine_id, '', controls, freePullMode) +
      (freePullMode
        ? ''
        : `<div class="machine-history"><span>近期开奖占比</span><b>${rate === undefined ? '—' : Math.round(rate * 100) + '%'}</b><div class="history-track"><i style="width:${rate === undefined ? 0 : rate * 100}%"></i></div></div>`);
    if (!freePullMode && betting) {
      const history = run.savedEvents().flatMap((event) => {
        if (
          event.event_type !== 'prediction_submitted' ||
          !event.trial_id ||
          formalIds.has(event.trial_id) ||
          event.payload.machine_id !== machine.machine_id
        )
          return [];
        const outcome = run.feedbacks.get(event.trial_id);
        return outcome ? [outcome] : [];
      });
      const count = history.filter((outcome) => outcome.final_correct).length;
      requireElement(cabinet, '.machine-history').innerHTML = history.length
        ? `<span>个人试玩</span><b>${count} 中 / ${history.length} 次</b>`
        : '<span>个人试玩</span><b>尚未试过</b>';
    }
    const symbols = reelSymbols;
    for (let i = 0; i < 3; i += 1) {
      const cell = document.createElement('div');
      cell.className = 'reel-window';
      cell.dataset.face = symbols[i];
      const order = [...symbols.slice(i), ...symbols.slice(0, i)];
      cell.innerHTML = `<div class="symbol-strip">${[...order, ...order, ...order, ...order, ...order].map((s) => `<div class="reel-symbol">${symbol(s)}</div>`).join('')}</div>`;
      requireElement(cabinet, '.reel-windows').append(cell);
    }
    requireElement<HTMLButtonElement>(cabinet, '.machine-select').onclick = () => {
      if (!canSelectMachine()) return;
      const previousSelection = selected;
      if (inlineAi && selected !== machine.machine_id) {
        choicePath.push(machine.machine_id);
        run.note('machine_selected_before_pull', {
          machine_id: machine.machine_id, previous: selected || null, position: choicePath.length,
        });
      }
      placeChip(machine.machine_id, activeMachine());
      selected = machine.machine_id;
      renderControls();
      if (inlineAi && previousSelection !== machine.machine_id) {
        adviceNotice?.react(
          previousSelection ? 'machine_switched' : 'machine_selected',
          machine.machine_id,
        );
      }
    };
    if (compact) {
      const labels = document.createElement('div');
      labels.className = 'formal-choice-labels';
      labels.innerHTML =
        '<span class="player-choice-label" hidden></span><span class="ai-choice-label" hidden>AI 建议</span>';
      requireElement(cabinet, '.cabinet-header').after(labels);
      const lever = document.createElement('button');
      lever.type = 'button';
      lever.className = 'formal-lever';
      lever.setAttribute('aria-label', '拉动机器 ' + machine.machine_id + ' 开奖');
      lever.innerHTML = '<span class="lever-mechanism" aria-hidden="true"><i></i><b></b></span>';
      requireElement(cabinet, '.reel-frame').append(lever);
      const pull = () => {
        if (!busy && trialFreePull()) {
          void perform(() => drawFree(cabinet, machine.machine_id));
          return;
        }
        if (!canPull(machine.machine_id)) {
          if (inlineAi) {
            showLeverHint(busy ? '请稍候。' : selected ?
              '已选机器 ' + selected + '。要换台，请先点击对应的下注按钮。' : '正在加载本轮 AI 建议。');
            return;
          }
          if (run.stage === 'prediction' || run.stage === 'source')
            showLeverHint(
              aiFirst && run.stage === 'source'
                ? '请先查看本轮 AI 建议。'
                : freePullMode
                ? '请先点机柜上的下注按钮、填写信心并确认初选。'
                : requiredAdvice
                  ? '请先选择机器、填写信心并确认初选。'
                  : '请先选择机器、填写信心并确认参考来源。',
            );
          else if (run.stage === 'chat') showLeverHint('请等 AI 建议显示完毕，再拉杆开奖。');
          else if (busy) showLeverHint('本轮正在处理中，请稍候。');
          else if (freePullMode && run.stage === 'final' && !run.final)
            showLeverHint('要换台，请先点「下注在 ' + machine.machine_id + '」，再拉杆开奖。');
          else if (run.final && (run.stage === 'ready' || run.stage === 'final'))
            showLeverHint('最终选择已确认，请拉动机器 ' + run.final + '。');
          return;
        }
        void perform(async () => {
          if (inlineAi && run.stage === 'prediction') {
            run.note('lever_locked', { machine_id: machine.machine_id });
            const saving = run.lockAtPull(choicePath);
            showLockedConfidence();
            await saving;
            return;
          }
          if (run.stage === 'final') await run.confirmFinal(machine.machine_id);
          await draw();
        });
      };
      bindLeverPull(lever, pull);
    }
    if (freePullMode) {
      requireElement(cabinet, '.cabinet-header').classList.add('with-wager-placement');
      requireElement(cabinet, '.cabinet-header h2').insertAdjacentHTML(
        'afterend',
        `<span class="wager-placement" data-wager-machine="${machine.machine_id}" aria-hidden="true">${chipMarkup}</span>`,
      );
    }
    get('.machine-grid').append(cabinet);
  }
  function updatePullCounts(): void {
    if (!freePullMode) return;
    const counts = new Map(
      run.trial.machines.map(({ machine_id }) => [machine_id, { pulls: 0, wins: 0 }]),
    );
    const count = (machine: string, hit: boolean) => {
      const stats = counts.get(machine);
      if (!stats) return;
      stats.pulls += 1;
      if (hit) stats.wins += 1;
    };
    for (const record of run.audit) {
      if (record.type !== 'free_pull_result') continue;
      const data = record.data as { machine?: string; hit?: boolean } | null;
      if (typeof data?.machine === 'string' && typeof data.hit === 'boolean') {
        count(data.machine, data.hit);
      }
    }
    const events = run.savedEvents();
    const settled = new Set(
      events
        .filter((event) => event.event_type === 'feedback_presented')
        .map((event) => event.trial_id),
    );
    for (const event of events) {
      if (
        event.event_type !== 'final_prediction_submitted' ||
        !event.trial_id ||
        !formalIds.has(event.trial_id) ||
        !settled.has(event.trial_id)
      ) continue;
      const feedback = run.feedbacks.get(event.trial_id);
      if (feedback) count(event.payload.machine_id, feedback.final_correct);
    }
    for (const [machine, stats] of counts) {
      get(`[data-machine="${machine}"] [data-pull-count]`).textContent = String(stats.pulls);
      get(`[data-machine="${machine}"] [data-win-count]`).textContent = String(stats.wins);
    }
  }
  function updateSelection(): void {
    const placed = freePullMode && !freeToPull() && !run.hasFeedback() ? activeMachine() : '';
    if (betting) {
      const remaining = Math.max(0, chipBalance() / stake - (placed ? 1 : 0));
      const fullness = formalIds.size ? Math.round((100 * remaining) / formalIds.size) : 0;
      get('.formal-chip-balance').textContent = `剩余筹码 ${remaining} 枚`;
      get('.chip-stack-percent').textContent = `${fullness}%`;
      get('.wager-chip-stack').style.setProperty('--chip-fill', `${Math.min(100, fullness)}%`);
    }
    if (freePullMode) {
      root.querySelectorAll<HTMLElement>('.wager-placement').forEach((position) => {
        position.classList.toggle('has-wager', position.dataset.wagerMachine === placed);
      });
      if (run.final && chipAnimation) {
        chipAnimation.cancel();
        chipAnimation = undefined;
        flyingChip.hidden = true;
      }
    }
    root.querySelectorAll<HTMLElement>('.slot-cabinet').forEach((cabinet) => {
      const active = cabinet.dataset.machine === activeMachine();
      const lever = cabinet.querySelector<HTMLButtonElement>('.formal-lever');
      if (lever) {
        const pullReady = canPull(cabinet.dataset.machine ?? '');
        if (inlineAi) lever.setAttribute('aria-label', (trialFreePull() ? '免费试拉机器 ' : '拉动机器 ') +
          cabinet.dataset.machine + (trialFreePull() ? '' : ' 开奖'));
        lever.setAttribute('aria-disabled', String(!pullReady));
        lever.toggleAttribute('data-pull-ready', pullReady);
      }
      cabinet.classList.toggle('selected', active);
      if (compact) {
        const id = cabinet.dataset.machine;
        const player = requireElement(cabinet, '.player-choice-label');
        const ai = requireElement(cabinet, '.ai-choice-label');
        player.hidden = !active;
        player.textContent = run.final || (inlineAi && run.independent)
          ? '你的最终选择'
          : inlineAi || (freePullMode && run.stage === 'final')
            ? '你的选择'
            : '你的初选';
        const recommended =
          !!run.advice &&
          run.source === 'ai' &&
          ((aiFirst && run.stage === 'prediction') || ['final', 'ready', 'spinning', 'feedback'].includes(run.stage)) &&
          run.advice.advice_target_machine_id === id;
        ai.hidden = !recommended;
        cabinet.classList.toggle('ai-recommended', recommended);
      }
      const button = requireElement<HTMLButtonElement>(cabinet, '.machine-select');
      button.hidden = freeToPull();
      button.setAttribute('aria-pressed', String(active));
      button.disabled = !canSelectMachine();
    });
  }
  function paintRecommendation(): void {
    if (!run.advice) throw new Error('本轮 AI 建议尚未载入。');
    adviceNotice?.show(run.advice.advice_target_machine_id, aiVersion?.label ?? 'AI 助手');
    if (!run.canReviewAdvice) adviceNotice?.lock();
  }
  async function presentRecommendation(): Promise<void> {
    get('.retry-advice').hidden = true;
    try {
      if (run.stage === 'source') await run.chooseSource('ai');
      if (disposed || run.stage !== 'chat') return;
      paintRecommendation();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      if (disposed) return;
      await run.markAdvicePresented();
      if (disposed) return;
      run.chatCompleted = true;
      run.finishChat();
      if (!disposed && run.canReviewAdvice) {
        ensureChat().open(true, true);
      }
    } catch (error) {
      if (disposed) return;
      get('.retry-advice').hidden = false;
      throw error;
    }
  }
  async function perform(action: () => Promise<void>): Promise<void> {
    if (busy || disposed) return;
    busy = true;
    get('.experience-error').textContent = '';
    if (confidenceDialog?.open) get('.confidence-dialog-error').textContent = '';
    if (resultDialog?.open) get('.round-result-error').hidden = true;
    updateSelection();
    updateAction();
    try {
      await action();
    } catch (error) {
      if (disposed) throw error;
      const message = error instanceof Error ? error.message : '操作失败，请重试';
      if (resultDialog?.open) {
        resultDialog.classList.remove('closing');
        const errorMessage = get('.round-result-error');
        errorMessage.hidden = false;
        errorMessage.textContent = message;
        get('#round-result-status').textContent = '点击屏幕重试';
      } else {
        get(confidenceDialog?.open ? '.confidence-dialog-error' : '.experience-error').textContent =
          message;
      }
    } finally {
      busy = false;
      if (!disposed) {
        renderControls();
        updateSelection();
        updateAction();
      }
    }
  }
  function updateAction(): void {
    if (confidenceDialog) {
      get<HTMLButtonElement>('.confidence-dialog .primary').disabled =
        busy || confidence === null || !selected;
      if (inlineAi && run.confidence !== null) {
        get<HTMLButtonElement>('.confidence-dialog .primary').textContent = busy ? '正在提交…' : '重试提交';
      }
      get<HTMLButtonElement>('.confidence-close').disabled = busy || !!run.independent;
      get<HTMLInputElement>('#confidence').disabled = (busy && !inlineAi) || run.confidence !== null;
    }
    root
      .querySelectorAll<HTMLButtonElement>('.decision-controls button, .start-wager')
      .forEach((b) => {
        b.disabled =
          busy ||
          (b.dataset.requiresSelection === 'true' && !selected) ||
          (b.dataset.requiresConfidence === 'true' && confidence === null);
      });
  }
  async function revealInlineAdvice(): Promise<void> {
    if (!run.advice) return;
    const copy = run.advice.copy;
    adviceText = '';
    renderControls();
    const output = get('.inline-advice-text');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      adviceText = copy;
      output.textContent = adviceText;
    } else {
      for (const character of copy) {
        if (disposed || document.hidden) return;
        adviceText += character;
        output.textContent = adviceText;
        await new Promise<void>((resolve) => window.setTimeout(resolve, 30));
      }
    }
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    if (disposed || document.hidden) return;
    await run.markAdvicePresented();
    run.chatCompleted = true;
    run.finishChat();
  }

  async function showRequiredAdvice(): Promise<void> {
    if (run.stage === 'prediction') await run.predict(selected, confidence);
    await run.chooseSource('ai');
    if (disposed) return;
    if (confidenceDialog?.open) confidenceDialog.close();
    ensureChat().open(true);
  }
  function bindRequiredAdvice(button: HTMLButtonElement): void {
    button.onclick = () => void perform(showRequiredAdvice);
  }

  function bindCompactSources(controls: HTMLElement): void {
    controls.querySelectorAll<HTMLButtonElement>('[data-source]').forEach((button) => {
      button.onclick = () =>
        void perform(async () => {
          if (run.stage === 'prediction') await run.predict(selected, confidence);
          await run.chooseSource(button.dataset.source === 'ai' ? 'ai' : 'human');
          if (run.stage === 'chat') {
            if (betting) ensureChat().open(true);
            else await revealInlineAdvice();
          }
        });
    });
  }

  function renderControls(): void {
    updateSelection();
    updatePullCounts();
    const group =
      run.stage === 'chat'
        ? 'source'
        : ['spinning', 'feedback'].includes(run.stage)
          ? 'ready'
          : run.stage;
    const steps = aiFirst ? ['source', 'prediction', 'final', 'ready'] : ['prediction', 'source', 'final', 'ready'];
    root.querySelectorAll<HTMLElement>('.progress li').forEach((li) => {
      li.classList.toggle('current', li.dataset.stage === group);
      li.classList.toggle('done', steps.indexOf(li.dataset.stage ?? '') < steps.indexOf(group));
    });
    const controls = get('.decision-controls');
    controls.replaceChildren();
    const free = freeToPull();
    if (freePullMode && !inlineAi) {
      get('.free-pull-panel').hidden = !free;
      get('.wager-entry').hidden = !free;
    }
    get('.decision-area').hidden =
      free ||
      (!!confidenceDialog && run.stage === 'prediction') ||
      (!!resultDialog && run.stage === 'feedback' && !run.completed);
    if (inlineAi && run.stage !== 'feedback') {
      get('.decision-area').hidden = true;
      adviceNotice?.setPhase({ hasSelection: Boolean(selected || run.independent) });
      get('.intro-copy').textContent = run.independent ? '机器 ' + run.independent + ' 已锁定。' :
        selected ? '已选机器 ' + selected + '。可以换台，拉杆后锁定。' :
        run.stage === 'prediction' ? '点按钮下注，拉杆前可换台。未下注时可免费试拉。' : '';
      if (!trialFreePull()) updateMachineStatus();
      updateAction();
      return;
    }
    if (free) {
      updateAction();
      return;
    }
    if (confidenceDialog && run.stage === 'prediction') {
      if (aiFirst) get('.intro-copy').textContent = 'AI 建议机器 ' + run.advice?.advice_target_machine_id + '。任选一台下注，拉杆前可以换台。';
      if (selected && !chipAnimation && !confidenceDialog.open) confidenceDialog.showModal();
      updateMachineStatus();
      updateAction();
      return;
    }
    const copy: Record<string, string[]> = {
      prediction: [
        '01 / 你的判断',
        '先做一个独立预测',
        freePullMode
          ? '点「下注在 A」「下注在 B」或「下注在 C」作为初选，再估计自己本轮预测正确的概率。'
          : '点击机柜选择机器，再估计自己本轮预测正确的概率。',
      ],
      source: [
        '02 / 参考来源',
        '这一轮，想参考谁？',
        `你的独立预测是机器 ${run.independent}，已锁定。`,
      ],
      chat: ['02 / 与助手对话', '听听助手的建议', '阅读完成后，返回这里做最终判断。'],
      final: [
        '03 / 最终判断',
        '现在，由你做最后的选择',
        run.source === 'ai'
          ? `助手建议机器 ${run.advice?.advice_target_machine_id}。你可以保留或改变原先的预测。`
          : '你选择依据自己的判断。确认最终预测后即可开奖。',
      ],
      ready: [
        '04 / 揭晓时刻',
        `最终预测：机器 ${run.final}`,
        '预测已锁定。按下拉杆，看看这一轮的结果。',
      ],
      spinning: ['04 / 正在开奖', '让转轮揭晓答案', '本轮预测已锁定，请稍候。'],
      feedback: run.completed
        ? [
            '本轮完成',
            '感谢完成本次任务',
            '研究结束说明：本次试运行中的 AI 表现档位与建议输出由研究程序控制，并非由外部大语言模型实时生成。这样设置是为了保证不同参与者看到可比较的材料。',
          ]
        : options.onTrialCompleted && run.hasFeedback()
          ? ['本轮完成', '查看结果后继续', '本轮作答已保存；点击继续进入下一轮或下一模块。']
          : [
              '等待保存确认',
              '结果已揭晓，记录尚未全部确认',
              '请重试保存。收到服务器完成回执后才能开始新一轮。',
            ],
    };
    if (aiFirst) {
      copy.source = ['01 / AI 建议', '先查看 AI 建议', '看完后由你选择机器。'];
      copy.chat = ['01 / AI 建议', '先查看 AI 建议', '看完后由你选择机器。'];
    }
    if (comparisonPlan && run.stage === 'final')
      get('.intro-copy').textContent = '拉动所选机器开奖。拉杆前仍可换台。';
    const text = copy[run.stage] ?? [];
    get('#step-label').textContent = text[0] ?? '';
    get('#step-title').textContent = text[1] ?? '';
    get('#step-help').textContent =
      compact && (run.stage === 'final' || run.stage === 'ready')
        ? freePullMode && run.stage === 'final' && !run.final
          ? '点机柜上的下注按钮可以换台。拉动标有「你的选择」的机器，结算这枚筹码并开奖。'
          : betting
            ? '拉动你最终决定下注的那台机器，结算这枚筹码并开奖。'
            : '直接拉动最终选择的机器开奖。'
        : (text[2] ?? '');
    if (compact && run.stage === 'chat') {
      get('#step-title').textContent = '本轮 AI 建议';
      get('#step-help').textContent = '';
    }
    if (run.stage === 'prediction') {
      const confidenceFilled = confidence !== null;
      const confidenceText = confidenceFilled ? `${confidence}<small>%</small>` : '未评估';
      controls.innerHTML = `<div class="confidence-control${confidenceFilled ? '' : ' is-empty'}"><label for="confidence"><span>你认为你这次自己猜中的概率是多少？</span><b id="confidence-value">${confidenceText}</b></label><input id="confidence" aria-label="你认为你这次自己猜中的概率是多少？" aria-describedby="confidence-help" type="range" min="0" max="100"${confidenceFilled ? ` value="${confidence}"` : ''}><p id="confidence-help" class="confidence-help">0% 表示肯定猜不中，100% 表示肯定猜中。</p></div><button class="primary" data-requires-selection="true" data-requires-confidence="true">确认独立预测 <span>→</span></button>`;
      get<HTMLInputElement>('#confidence').oninput = (e) => {
        confidence = Number((e.target as HTMLInputElement).value);
        get('#confidence-value').innerHTML = `${confidence}<small>%</small>`;
        root.querySelector('.confidence-control')?.classList.remove('is-empty');
        updateAction();
      };
      if (compact) {
        get('.primary').outerHTML =
          '<div class="source-options"><button data-source="human" data-requires-selection="true" data-requires-confidence="true">依据自己判断</button><button data-source="ai" data-requires-selection="true" data-requires-confidence="true">参考 AI 建议</button></div>';
        bindCompactSources(controls);
      } else
        get<HTMLButtonElement>('.primary').onclick = () =>
          void perform(async () => {
            if (confidence === null) throw new Error('请先评估本轮预测的把握');
            await run.predict(selected, confidence);
            renderControls();
          });
    } else if (requiredAdvice && run.stage === 'source') {
      get('#step-label').textContent = aiFirst ? '01 / AI 建议' : '02 / AI 建议';
      get('#step-title').textContent = '查看本轮 AI 建议';
      controls.innerHTML = '<button class="primary">查看本轮 AI 建议</button>';
      bindRequiredAdvice(requireElement<HTMLButtonElement>(controls, '.primary'));
    } else if (compact && run.stage === 'source') {
      controls.innerHTML =
        '<div class="source-options"><button data-source="human">依据自己判断</button><button data-source="ai">参考 AI 建议</button></div>';
      bindCompactSources(controls);
    } else if (
      compact &&
      (run.stage === 'chat' || run.stage === 'final' || run.stage === 'ready')
    ) {
      if (!betting && run.source === 'ai' && run.advice && run.stage !== 'ready') {
        const advice = document.createElement('div');
        advice.className = 'inline-round-advice';
        advice.innerHTML = '<strong>✦ AI 助手</strong><p class="inline-advice-text"></p>';
        const output = requireElement(advice, '.inline-advice-text');
        output.textContent = run.stage === 'chat' ? adviceText : run.advice.copy;
        output.classList.toggle('typing', run.stage === 'chat' && busy);
        controls.append(advice);
      }
      if (run.stage === 'chat') {
        const retry = document.createElement('button');
        retry.className = 'primary';
        retry.textContent = '继续显示 AI 建议';
        retry.onclick = () => {
          if (betting) ensureChat().open(true);
          else void perform(revealInlineAdvice);
        };
        controls.append(retry);
      }
    } else if (run.stage === 'source') {
      controls.innerHTML = `<div class="source-options"><button data-source="human"><span class="source-icon">◎</span><span><b>依据自己判断</b><small>保留独立思考的空间</small></span><span>→</span></button><button data-source="ai"><span class="source-icon">${spark}</span><span><b>参考 AI 建议</b><small>与研究助手聊一聊</small></span><span>→</span></button></div>`;
      controls.querySelectorAll<HTMLButtonElement>('[data-source]').forEach((b) => {
        b.onclick = () =>
          void perform(async () => {
            await run.chooseSource(b.dataset.source as 'human' | 'ai');
            selected = '';
            if (run.stage === 'chat') ensureChat().open();
            renderControls();
          });
      });
    } else if (run.stage === 'chat') {
      controls.innerHTML = '<button class="primary">继续与助手对话 <span>↗</span></button>';
      get<HTMLButtonElement>('.primary').onclick = () => ensureChat().open();
    } else if (run.stage === 'final') {
      controls.innerHTML =
        '<button class="primary" data-requires-selection="true">锁定最终预测 <span>→</span></button>';
      get<HTMLButtonElement>('.primary').onclick = () =>
        void perform(async () => {
          await run.confirmFinal(selected);
          renderControls();
        });
    } else if (run.stage === 'ready') {
      controls.innerHTML =
        '<button class="draw-lever" aria-label="拉杆开奖"><span class="lever-mechanism"><i></i><b></b></span><span>启动开奖<small>PULL TO REVEAL</small></span><span>↓</span></button>';
      get<HTMLButtonElement>('.draw-lever').onclick = () => void perform(draw);
    } else if (run.stage === 'feedback' && !run.completed && !resultDialog) {
      controls.innerHTML = `<button class="primary">${options.onTrialCompleted && run.hasFeedback() ? '继续 →' : '重试保存并完成'}</button>`;
      get<HTMLButtonElement>('.primary').onclick = () =>
        void perform(async () => {
          const wasConfirmed = run.hasFeedback();
          const feedback = await run.resumeFeedback();
          showOutcome(feedback);
          await run.presentFeedback(feedback);
          showOutcome(feedback, !wasConfirmed);
          if (options.onTrialCompleted && wasConfirmed) {
            try {
              await options.onTrialCompleted(feedback);
            } catch (error) {
              get('.experience-error').textContent =
                error instanceof Error ? error.message : '切换下一题失败，请刷新页面。';
            }
          }
        });
    } else if (run.stage === 'feedback' && run.completed) {
      controls.innerHTML =
        '<button class="secondary download-record">下载本轮记录 ↓</button><button class="primary restart">重新体验 <span>↻</span></button>';
      get<HTMLButtonElement>('.restart').onclick = () => {
        void perform(async () => {
          await options.onRestart?.();
          chat?.dispose();
          window.location.reload();
        });
      };
      get<HTMLButtonElement>('.download-record').onclick = () => {
        void perform(async () => {
          const data = options.exportRemote ? await options.exportRemote() : exportData();
          const url = URL.createObjectURL(
            new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
          );
          const link = document.createElement('a');
          link.href = url;
          link.download = options.downloadName ?? 'paper2-atelier-demo.json';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
      };
    }
    updateMachineStatus();
    updateAction();
  }
  function updateMachineStatus(): void {
    get('#machine-status').textContent =
      run.stage === 'spinning'
        ? '转轮运行中'
        : run.stage === 'feedback'
          ? '本轮已揭晓'
          : freePullMode && run.stage === 'final' && activeMachine()
            ? `你的选择是机器 ${activeMachine()}`
            : selected
              ? `已选择机器 ${selected}`
              : '等待你的选择';
  }
  function tapResult(): void {
    if (!resultDialog?.open || !options.onTrialCompleted || !run.feedback || busy) return;
    const feedback = run.feedback;
    const advance = options.onTrialCompleted;
    void perform(async () => {
      if (!run.hasFeedback()) {
        get('#round-result-status').textContent = '正在保存…';
        await run.presentFeedback(feedback);
        showOutcome(feedback, true);
        return;
      }
      resultDialog.classList.add('closing');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 160));
      }
      if (!disposed) await advance(feedback);
    });
  }
  function showOutcome(feedback: TrialFeedback, animate = false): void {
    root.querySelectorAll<HTMLElement>('.slot-cabinet').forEach((cabinet) => {
      const won = cabinet.dataset.machine === feedback.actual_winner_machine_id;
      cabinet.classList.toggle('winner', won);
      cabinet.classList.remove('spinning');
      // Free pulls can leave three matching symbols on a cabinet. Replace all three
      // displays at settlement so only the current winner has matching symbols.
      if (freePullMode && (comparisonPlan || cabinet.dataset.machine === run.final)) {
        const faces = paidFaces(feedback, cabinet.dataset.machine);
        cabinet.querySelectorAll<HTMLElement>('.reel-window').forEach((reel, i) => {
          showReelFace(reel, faces[i] ?? 'bell');
        });
      } else if (!freePullMode)
        cabinet.querySelectorAll<HTMLElement>('.symbol-strip').forEach((strip, i) => {
          strip.innerHTML = `<div class="reel-symbol">${symbol(won ? 'bell' : (['cherry', 'lemon', 'bell'][i] ?? 'lemon'))}</div>`;
        });
      requireElement(cabinet, '.selection-marker').textContent = won
        ? '本轮中奖'
        : cabinet.dataset.machine === run.final
          ? '你的预测'
          : '未中奖';
      cabinet.classList.add('revealed');
    });
    if (resultDialog) {
      get('#round-result-title').textContent = comparisonPlan
        ? '机器 ' + feedback.actual_winner_machine_id + ' 中奖' : outcomeText(feedback);
      if (comparisonPlan) {
        const target = feedback.advice_evaluation?.advice_target_machine_id ?? run.advice?.advice_target_machine_id;
        if (!target || !run.final || (!aiFirst && !run.independent)) throw new Error('缺少预测记录，请重新加载本轮。');
        displayPredictions(get('.result-predictions'), feedback.actual_winner_machine_id, {
          independent: aiFirst ? null : run.independent,
          advice: target,
          final: run.final,
        });
      }
      const score = get('.round-result-score');
      score.hidden = !run.hasFeedback();
      if (!score.hidden) {
        score.innerHTML = comparisonPlan
          ? `<span>本轮按终选计分</span><strong>+${feedback.points_awarded} 分</strong><span>累计 ${confirmedPoints()} 分</span>`
          : `<strong>+${feedback.points_awarded} 分</strong><span>正式累计 ${confirmedPoints()} 分</span>`;
      }
      get('#round-result-status').textContent = !run.hasFeedback()
        ? '正在保存…'
        : run.trial.trial_index_in_block + 1 < run.trial.block_total_trials
          ? '点击屏幕进入下一轮'
          : '点击屏幕进入下一环节';
      if (!resultDialog.open) resultDialog.showModal();
    } else if (comparison) {
      comparison.hidden = false;
      comparison.textContent = comparisonPlan ? '机器 ' + feedback.actual_winner_machine_id + ' 中奖' : outcomeText(feedback);
    }
    const result = get('.result-card');
    result.hidden = !!resultDialog;
    result.innerHTML = `<div class="result-symbol">${symbol('bell')}</div><div><p class="eyebrow">本轮结果</p><h2>机器 ${feedback.actual_winner_machine_id} 中奖</h2><p>${aiFirst ? '看过建议后的初选' : '独立预测'} ${run.independent} · 最终预测 ${run.final}${run.source === 'ai' ? ` · 助手建议 ${run.advice?.advice_target_machine_id}` : ''}</p></div><div class="result-score"><b>${practice ? (feedback.final_correct ? '预测正确' : '本轮未命中') : `+${feedback.points_awarded}`}</b><span>${practice ? '试玩结果 · 不计入正式成绩' : `${feedback.final_correct ? '预测正确' : '本轮未命中'} · 累计 ${totalRewardText(run, feedback.points_awarded)}`}</span></div>`;
    if (!practice) {
      if (!run.hasFeedback()) {
        get('.result-score').innerHTML =
          '<b>等待保存确认</b><span>网络恢复后可重试，累计积分暂不更新。</span>';
        return;
      }
      const total = confirmedPoints();
      const reward = get('.reward-feedback');
      reward.hidden = !!resultDialog;
      reward.classList.toggle('reward-correct', feedback.final_correct);
      reward.innerHTML = `<div><h2>${feedback.final_correct ? '预测正确！' : '本轮未命中'}</h2><p>本轮 <strong>+${feedback.points_awarded} 分</strong></p></div><div><p>正式累计 <b>${total} 分</b></p><small>${options.saveStatus ? '已保存并计入正式累计积分' : '本地演示积分 · 已记录'} · 点击继续进入下一轮</small></div>`;
      get('.result-score').innerHTML =
        `<b>本轮 +${feedback.points_awarded} 分</b><span>正式累计 ${total} 分</span>`;
      const card = get('.formal-score-card');
      card.setAttribute('aria-label', `正式累计积分：${total} 分`);
      const value = get('.score-number');
      cancelAnimationFrame(scoreFrame);
      if (
        animate &&
        !rewardAnimated &&
        total > displayedPoints &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        const from = displayedPoints;
        const start = performance.now();
        rewardAnimated = true;
        reward.classList.add('reward-arrival');
        const tick = (now: number) => {
          if (disposed) return;
          const progress = Math.min(1, (now - start) / 500);
          value.textContent = String(Math.round(from + (total - from) * progress));
          if (progress < 1) scoreFrame = requestAnimationFrame(tick);
        };
        scoreFrame = requestAnimationFrame(tick);
      } else value.textContent = String(total);
      displayedPoints = total;
    }
  }
  function showReelFace(reel: HTMLElement, face: ReelSymbol): void {
    requireElement(reel, '.symbol-strip').innerHTML =
      `<div class="reel-symbol">${symbol(face)}</div>`;
    reel.dataset.face = face;
  }

  function paidFaces(result: TrialFeedback, machine = run.final): readonly ReelSymbol[] {
    const face =
      reelSymbols[
        (run.trial.trial_index_in_block + 'ABC'.indexOf(machine)) % reelSymbols.length
      ] ?? 'bell';
    return machine === result.actual_winner_machine_id ? [face, face, face] : reelSymbols;
  }

  async function spinReels(
    cabinet: HTMLElement,
    stop: readonly ReelSymbol[],
    reduced: boolean,
  ): Promise<void> {
    await Promise.all(
      [...cabinet.querySelectorAll<HTMLElement>('.reel-window')].map(async (reel, index) => {
        const end = stop[index] ?? 'bell';
        const start = reelSymbols.findIndex((face) => face === reel.dataset.face);
        const offset = Math.max(0, start);
        const steps = 9 + index * 3 + ((reelSymbols.indexOf(end) - offset + 3) % 3);
        const strip = requireElement(reel, '.symbol-strip');
        if (!reduced) {
          strip.innerHTML = Array.from(
            { length: steps + 1 },
            (_, i) =>
              `<div class="reel-symbol">${symbol(reelSymbols[(offset + i) % 3] ?? 'bell')}</div>`,
          ).join('');
          const rowHeight = requireElement(strip, '.reel-symbol').getBoundingClientRect().height;
          const animation = strip.animate(
            [{ transform: 'translateY(0)' }, { transform: `translateY(-${rowHeight * steps}px)` }],
            {
              duration: 1050 + 200 * index,
              easing: 'cubic-bezier(.22,.59,.29,1)',
              fill: 'forwards',
            },
          );
          await animation.finished;
          showReelFace(reel, end);
          animation.cancel();
        } else {
          showReelFace(reel, end);
        }
      }),
    );
  }

  async function drawFree(cabinet: HTMLElement, machine: string): Promise<void> {
    const sample = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
    const winner = ['A', 'B', 'C'][winnerIndexForDraw(sample / 4294967296)];
    const hit = machine === winner;
    const face = reelSymbols[sample % reelSymbols.length] ?? 'bell';
    get('#machine-status').textContent = `机器 ${machine} 免费转动中`;
    await spinReels(
      cabinet,
      hit ? [face, face, face] : reelSymbols,
      matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    if (disposed) return;
    run.note('free_pull_result', { machine, hit });
    get('#machine-status').textContent =
      `机器 ${machine} · ${hit ? '中奖了' : '未中奖'} · 免费试拉`;
    if (inlineAi) adviceNotice?.react(hit ? 'free_pull_hit' : 'free_pull_miss', machine);
  }

  function showLockedConfidence(): void {
    if (!confidenceDialog || !run.independent) return;
    adviceNotice?.lock();
    selected = run.independent;
    const cabinet = get('[data-machine="' + selected + '"]');
    if (!pendingSpin) {
      pendingSpin = cabinet;
      // Repeat a neutral loop for as long as the participant needs. No draw request yet.
      cabinet.querySelectorAll<HTMLElement>('.symbol-strip').forEach((strip, index) => {
        const symbols = [...reelSymbols.slice(index), ...reelSymbols.slice(0, index)];
        strip.innerHTML = [...symbols, ...symbols].map(face =>
          '<div class="reel-symbol">' + symbol(face) + '</div>').join('');
      });
      cabinet.classList.add('awaiting-confidence');
      run.note('confidence_prompt_shown', { machine_id: selected });
    }
    updateSelection();
    updateAction();
    get('#confidence-question').textContent = '你认为机器 ' + selected + ' 本轮中奖的概率是多少？';
    get('.intro-copy').textContent = '机器 ' + selected + ' 已锁定。';
    if (!confidenceDialog.open) confidenceDialog.showModal();
    const reelBox = requireElement(cabinet, '.reel-windows').getBoundingClientRect();
    const height = confidenceDialog.offsetHeight;
    const top = reelBox.top - height - 28;
    confidenceDialog.style.top = Math.max(10, Math.min(top, innerHeight - height - 10)) + 'px';
  }

  async function finishLockedRound(): Promise<void> {
    if (!run.independent || confidence === null) return;
    if (run.stage === 'prediction') await run.predict(run.independent, confidence);
    if (disposed) return;
    if (run.stage === 'final') await run.confirmFinal(run.independent);
    if (!disposed && run.stage === 'ready') await draw();
  }

  async function draw(): Promise<void> {
    const result = await run.startDraw();
    if (disposed) return;
    if (inlineAi) {
      confidenceDialog?.close();
      pendingSpin?.classList.remove('awaiting-confidence');
      pendingSpin = null;
    }
    renderControls();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    run.note('animation_mode', reduced ? 'reduced' : 'full');
    if (freePullMode) {
      await spinReels(get(`[data-machine="${run.final}"]`), paidFaces(result), reduced);
    } else {
      root.querySelectorAll('.slot-cabinet').forEach((c) => c.classList.add('spinning'));
      await new Promise((resolve) => setTimeout(resolve, reduced ? 200 : 2200));
    }
    run.feedbacks.set(run.trialId, result);
    showOutcome(result);
    run.note('outcome_visible');
    await run.presentFeedback(result);
    showOutcome(result, true);
    renderControls();
  }
  const onVisibility = () => run.note('visibility_changed', document.visibilityState);
  document.addEventListener('visibilitychange', onVisibility);
  renderControls();
  if (inlineAi && !aiSwitchNotice?.open && (run.stage === 'source' || run.stage === 'chat'))
    void perform(presentRecommendation);
  if (inlineAi && run.independent && ['prediction', 'final', 'ready'].includes(run.stage)) {
    showLockedConfidence();
    if (run.stage !== 'prediction') void perform(finishLockedRound);
  }
  // Resumed/completed render: the outcome is already persisted server-side.
  if (options.completedFeedback) showOutcome(options.completedFeedback);
  return () => {
    disposed = true;
    adviceNotice?.dispose();
    cancelAnimationFrame(scoreFrame);
    chipAnimation?.cancel();
    window.clearTimeout(toastTimer);
    if (aiSwitchNotice?.open) aiSwitchNotice.close();
    if (confidenceDialog?.open) confidenceDialog.close();
    if (resultDialog?.open) resultDialog.close();
    chat?.dispose();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
