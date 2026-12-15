import { requireElement } from './dom.js';
import { bindLeverPull } from './slot-cabinet.js';

const leverTarget = '[data-machine="A"] .machine-lever';
const reelTarget = '[data-machine="A"] .reel-frame';

const steps = [
  {
    target: leverTarget,
    title: '拉杆怎么用',
    detail: '点击红色手柄，或向下拖动。',
  },
  {
    target: reelTarget,
    title: '看转轮结果',
    detail: '转轮停下后，就能看到有没有中奖。',
  },
  {
    target: '.session-count',
    title: '这是试玩次数',
    detail: '数字表示三台机器合计已用和剩余的试玩次数。准备好了就可以开始下注。',
  },
  {
    target: '.room-record',
    title: '回看自己的试玩',
    detail:
      '这里会列出你拉过哪台、每次有没有中奖，以及累计获胜率。正式轮仍能看到各台的个人试玩统计。',
  },
  {
    target: '.practice-confidence-preview',
    title: '本轮信心',
    detail: '本轮你对自己猜中概率的判断',
  },
  {
    target: '.practice-ai-rate-preview',
    title: 'AI 助手命中率',
    detail: '这个百分比表示 AI 助手预测正确的设定比例。',
  },
  {
    target: '.practice-ai-advice-preview',
    title: 'AI 建议框',
    detail: '此处为 AI 的建议弹窗，建议由中转站的 DeepSeek API 实时输出。可遵循 AI 建议或者坚持自己判断。',
  },
  {
    target: '.practice-continue',
    title: '准备好就开始下注',
    detail: '准备好就点这里进入正式流程。拉动最终选定的机器才会下注并开奖。',
  },
] as const;

export function installPracticeGuide(
  root: HTMLElement,
  sessionId: string,
  guideOnly = false,
  completion?: {
    aiFirst?: boolean;
    inlineAi?: boolean;
    comparisonPlan?: boolean;
    onFinish: () => void;
    onPull?: () => Promise<void>;
    review?: boolean;
  },
): void {
  const onFinish = completion?.onFinish;
  const onPull = completion?.onPull;
  const review = completion?.review === true;
  const sourceSteps = guideOnly
    ? steps.filter((step) => !['.session-count', '.room-record'].includes(step.target))
    : steps;
  const guideSteps = completion
    ? sourceSteps.flatMap((step) => {
        if (completion.inlineAi && step.target === '.practice-ai-advice-preview')
          return [{ ...step, detail: '每轮开始会先弹出本轮 AI 分析，阅读完成后缩回右侧悬浮球（随时可点开重看，按住可拖动）。未下注前可先拉杆免费试拉（不计分），点击「下注」并拉杆才算正式轮。每轮中奖机器在拉杆前已客观确定；版本名称是实验标签，建议由程序模拟。' }];
        if (completion.inlineAi && step.target === '.practice-confidence-preview')
          return [{ ...step, detail: '拉杆后机器就锁定了。转轮转动时，估计这台机器中奖的概率，提交后查看结果。' }];
        if (completion.comparisonPlan && step.target === '.practice-ai-advice-preview') {
          const order = completion.aiFirst
            ? '每轮先看 AI 建议，再选一台并报告把握。'
            : '每轮先独立选一台并报告把握，再看 AI 建议。';
          return [{ ...step, detail: order + '拉杆前可以改选。版本名称是实验标签，建议由程序模拟。' }];
        }
        if (completion.comparisonPlan && step.target === '.practice-confidence-preview')
          return [{ ...step, detail: '选好机器后，用滑条估计这台机器本轮中奖的概率。' }];
        if (step.target === reelTarget)
          return [
            step,
            {
              target: '.practice-wager-preview',
              title: '下注才计入正式任务',
              detail: '下注筹码且猜中才得分。免费试拉不计分。',
            },
          ];
        if (step.target === '.practice-continue')
          return [
            {
              target: '.guide-next-stage',
              title: '确认你理解任务',
              detail: '下一步回答几道任务规则题，之后就可以进入机柜自由试拉。',
            },
          ];
        return [step];
      })
    : sourceSteps;
  const key = 'paper2-practice-guide-v1:' + sessionId;
  const replay = requireElement<HTMLButtonElement>(root, '.practice-guide-replay');
  const dialog = document.createElement('dialog');
  dialog.className = 'practice-guide';
  dialog.setAttribute('aria-labelledby', 'practice-guide-title');
  dialog.innerHTML = `<div class="practice-guide-focus" aria-hidden="true"></div>
    <section class="practice-guide-bubble">
      <button type="button" class="practice-guide-next" aria-describedby="practice-guide-detail">
        <span class="practice-guide-step"></span><strong id="practice-guide-title"></strong>
        <span id="practice-guide-detail"></span><span class="practice-guide-action"></span>
      </button>
      <div class="practice-guide-actions"><button type="button" class="practice-guide-back" disabled>← 上一步</button>${review ? '<button type="button" class="practice-guide-return">返回理解检验</button>' : ''}</div>
    </section>`;
  root.append(dialog);

  const focus = requireElement(dialog, '.practice-guide-focus');
  const bubble = requireElement(dialog, '.practice-guide-bubble');
  const next = requireElement<HTMLButtonElement>(dialog, '.practice-guide-next');
  const back = requireElement<HTMLButtonElement>(dialog, '.practice-guide-back');
  const lever = onPull
    ? (requireElement(root, leverTarget).cloneNode(true) as HTMLButtonElement)
    : undefined;
  if (lever && onPull) {
    lever.classList.replace('machine-lever', 'practice-guide-lever');
    lever.setAttribute('aria-label', '试拉机器 A');
    lever.setAttribute('aria-describedby', 'practice-guide-detail');
    lever.hidden = true;
    lever.disabled = false;
    dialog.append(lever);
    bindLeverPull(lever, () => {
      if (lever.disabled || lever.hidden) return;
      lever.disabled = true;
      lever.removeAttribute('data-pull-ready');
      void onPull().finally(() => {
        lever.disabled = false;
        lever.setAttribute('data-pull-ready', '');
        if (dialog.open && !lever.hidden && document.activeElement === document.body)
          lever.focus({ preventScroll: true });
      });
    });
  }
  let index = 0;
  const place = () => {
    const step = guideSteps[index];
    if (!dialog.open || !step) return;
    const rect = requireElement(root, step.target).getBoundingClientRect();
    const canTryLever = lever && step.target === leverTarget;
    const highlight = canTryLever ? requireElement(root, reelTarget).getBoundingClientRect() : rect;
    if (canTryLever) {
      lever.style.left = `${rect.left}px`;
      lever.style.top = `${rect.top}px`;
    }
    const left = Math.max(4, Math.min(rect.left, highlight.left) - 5);
    const top = Math.max(4, Math.min(rect.top, highlight.top) - 5);
    const right = Math.min(innerWidth - 4, Math.max(rect.right, highlight.right) + 5);
    const bottom = Math.min(innerHeight - 4, Math.max(rect.bottom, highlight.bottom) + 5);
    Object.assign(focus.style, {
      left: left + 'px',
      top: top + 'px',
      width: Math.max(0, right - left) + 'px',
      height: Math.max(0, bottom - top) + 'px',
    });
    const { width, height } = bubble.getBoundingClientRect();
    const x = Math.max(12, Math.min(innerWidth - width - 12, (left + right - width) / 2));
    const above = top - height - 12;
    const below = bottom + 12;
    const y = below + height <= innerHeight - 12 ? below : Math.max(12, above);
    Object.assign(bubble.style, { left: x + 'px', top: y + 'px' });
  };
  const showStep = (focusBack = false) => {
    const step = guideSteps[index];
    if (!step) return;
    const canTryLever = Boolean(lever && step.target === leverTarget);
    dialog.toggleAttribute('data-demo-pull', canTryLever);
    if (lever) {
      lever.hidden = !canTryLever;
      lever.toggleAttribute('data-pull-ready', canTryLever && !lever.disabled);
    }
    requireElement(dialog, '.practice-guide-step').textContent =
      `${index + 1} / ${guideSteps.length}`;
    requireElement(dialog, '#practice-guide-title').textContent =
      guideOnly && step.target === '.practice-continue' ? '继续到实验' : step.title;
    const detail = requireElement(dialog, '#practice-guide-detail');
    detail.textContent =
      guideOnly && step.target === '.practice-continue'
        ? '进入正式机柜后，可以自由试拉。想用筹码时再点「开始下注」。'
        : canTryLever
          ? '点击发光的红色手柄，或向下拖动，试试让转轮转起来。试拉不计分。'
        : step.detail;
    detail.hidden = !detail.textContent;
    requireElement(dialog, '.practice-guide-action').textContent =
      index < guideSteps.length - 1
        ? '下一步 →'
        : onFinish
          ? review ? '返回理解检验 →' : '开始理解检验 →'
          : '完成引导 →';
    requireElement(root, step.target).scrollIntoView({ block: 'center', behavior: 'instant' });
    place();
    back.disabled = index === 0;
    const focusTarget = focusBack && !back.disabled ? back : canTryLever && lever ? lever : next;
    focusTarget.focus({ preventScroll: true });
  };
  const open = () => {
    if (dialog.open) return;
    index = 0;
    dialog.showModal();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, { passive: true });
    showStep();
  };
  next.onclick = () => {
    if (index === guideSteps.length - 1) dialog.close();
    else {
      index += 1;
      showStep();
    }
  };
  back.onclick = () => {
    if (index === 0) return;
    index -= 1;
    showStep(true);
  };
  if (review) requireElement<HTMLButtonElement>(dialog, '.practice-guide-return').onclick =
    () => dialog.close();
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  dialog.addEventListener('close', () => {
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', place);
    try {
      sessionStorage.setItem(key, 'seen');
    } catch {
      /* Replay remains available. */
    }
    if (onFinish) {
      onFinish();
      return;
    }
    root.scrollIntoView({ block: 'start', behavior: 'instant' });
    replay.focus({ preventScroll: true });
  });
  replay.onclick = open;
  try {
    if (!review && sessionStorage.getItem(key) === 'seen') {
      onFinish?.();
      return;
    }
  } catch {
    /* Show once per mount. */
  }
  open();
}
