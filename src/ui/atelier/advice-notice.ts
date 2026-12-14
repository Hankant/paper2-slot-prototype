import { requireElement } from './dom.js';
import { enableOrbDrag } from './orb-drag.js';

export type OrbMood = 'idle' | 'talking' | 'curious' | 'happy' | 'dragging' | 'shy';
export type OrbTipTone = 'default' | 'apology';
export type OrbReaction =
  | 'free_pull_hit'
  | 'free_pull_miss'
  | 'machine_selected'
  | 'machine_switched';

export interface PreviousRoundOutcome {
  readonly aiHit: boolean;
  readonly humanHit: boolean;
}

export interface AdviceNoticeOptions {
  readonly previousOutcome?: PreviousRoundOutcome;
}

const FREE_PULL_IDLE_TIPS = [
  '不要忘了试拉哦！',
  '下注之后才算正式轮哦！',
  '我的建议不一定对！',
  '可以先免费试拉找找手感～',
  '直接拉杆就能免费试拉，不算积分的',
  '三台机器都可以先免费拉拉看哦',
  '想再听我聊聊思路？点我就能聊',
  '最终选哪台，完全由你决定～',
  '觉得我挡路的话，按住我就能拖走哦',
] as const;

const SELECTED_IDLE_TIPS = [
  '我的建议不一定对！',
  '拉杆前随时还能换台哦',
  '确定好了就拉下那台机器的拉杆吧！',
  '点其他机器的下注按钮还能换台～',
  '想再核对一下分析？点我随时聊',
  '最终决定权在你手里～',
] as const;

const WELCOME_DOCK_TIPS = [
  '不要忘了试拉哦！',
  '下注之后才算正式轮哦！',
  '我的建议不一定对！可以先免费试拉看看～',
] as const;

const DRAG_DROP_TIPS = [
  '搬家成功！我就待在这儿陪你～',
  '这里视野不错，随时点我查看分析哦',
] as const;

const HOVER_TIPS = [
  '点我就能重新看 AI 分析哦～',
  '按住我可以把我拖到顺手的位置哦',
  '我的建议不一定对！点我可以再聊聊',
] as const;

const AI_WRONG_HUMAN_RIGHT_TIPS = [
  '哎呀上一轮我错啦，你对了！你比我强得多！',
  '哇，上一轮我猜错了，你竟然对了！你比我强得多～',
  '哎呀我上一轮翻车啦，你对了！果然还是你厉害！',
  '上一轮我错了，你居然稳稳猜中！你比我强太多啦～',
] as const;

const AI_WRONG_BOTH_MISSED_TIPS = [
  '哎呀上一轮我错啦！这轮你自己多判断，别全信我哦',
  '上一轮我翻车啦……我的建议不一定对，这轮靠你啦！',
  '哎呀上一轮我猜错了，不好意思！这轮可以多试拉看看～',
] as const;

const avatar = `<span class="orb-core" aria-hidden="true">
  <svg viewBox="0 0 80 80" fill="none">
    <g class="orb-antenna">
      <path d="M39 25v-9" stroke="#e7fff6" stroke-width="3.5" stroke-linecap="round"/>
      <circle class="orb-antenna-tip" cx="39" cy="13" r="4.5" fill="#ffdc84"/>
    </g>
    <rect x="8" y="32" width="64" height="18" rx="8" fill="#9ce4c7"/>
    <path d="M15 40c0-14 8-20 25-20s25 6 25 20c0 13-8 20-24 20l-12 7 1-8C20 57 15 52 15 40Z" fill="#f7fffb"/>
    <rect x="21" y="28" width="38" height="24" rx="12" fill="#113f39"/>
    <path class="orb-sweat" d="M58 24c1.9 2.6 2.8 4.3 2.8 5.5a2.8 2.8 0 1 1-5.6 0c0-1.2.9-2.9 2.8-5.5Z" fill="#82ecff" stroke="#113f39" stroke-width="1.2"/>
    <g class="orb-face">
      <g class="orb-cheeks">
        <ellipse cx="27" cy="43.5" rx="3" ry="1.8" fill="#ff9e8a"/>
        <ellipse cx="53" cy="43.5" rx="3" ry="1.8" fill="#ff9e8a"/>
      </g>
      <g class="orb-eyes">
        <path class="orb-eye-normal" d="M31 37v4m18-4v4" stroke="#92ffdb" stroke-width="4" stroke-linecap="round"/>
        <path class="orb-eye-happy" d="M28 40q3-4 6 0m12 0q3-4 6 0" stroke="#92ffdb" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <path class="orb-eye-shy" d="M28 37l5 2.4-5 2.4m24-4.8-5 2.4 5 2.4" stroke="#92ffdb" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <g class="orb-eye-wide" stroke="#92ffdb" stroke-width="2.4" fill="#113f39">
          <circle cx="31" cy="39" r="3.2"/>
          <circle cx="49" cy="39" r="3.2"/>
        </g>
      </g>
      <g class="orb-mouth">
        <path class="orb-mouth-idle" d="M36 44q4 4 8 0" stroke="#c1ffe2" stroke-width="2.2" stroke-linecap="round"/>
        <path class="orb-mouth-shy" d="M35.5 45.2q2.2-2.2 4.5 0t4.5 0" stroke="#c1ffe2" stroke-width="2.1" stroke-linecap="round"/>
        <ellipse class="orb-mouth-talk" cx="40" cy="45.2" rx="3.4" ry="2.4" fill="#92ffdb"/>
        <circle class="orb-mouth-drag" cx="40" cy="45.2" r="2.2" stroke="#c1ffe2" stroke-width="2"/>
      </g>
    </g>
  </svg>
  <span class="orb-status-dot"></span>
  <span class="orb-badge">1</span>
</span>`;

/** The recommendation stays visible even if the participant never opens the conversation. */
export function mountAdviceNotice(
  host: HTMLElement,
  run: object,
  openChat: () => void,
  retry: () => void,
  options: AdviceNoticeOptions = {},
) {
  host.innerHTML = `<div class="recommendation-line">
    <h1 aria-live="polite">
      <span class="orb-loading">正在获取 AI 建议…</span>
      <button type="button" class="advice-orb" data-mood="idle" aria-haspopup="dialog" title="点击查看AI分析，按住可拖动" hidden>${avatar}</button>
      <button type="button" class="orb-bubble" aria-haspopup="dialog" hidden>
        <span class="orb-recommendation"></span>
        <span class="orb-caption"><span class="orb-name"></span><span>点击查看AI分析</span></span>
      </button>
    </h1>
    <div class="orb-pet-tip" aria-live="off" hidden>
      <span class="orb-pet-dot" aria-hidden="true"></span>
      <span class="orb-pet-text"></span>
    </div>
    <button type="button" class="retry-advice" hidden>重新加载建议</button>
  </div>
  <p class="intro-copy"></p>`;

  const orb = requireElement<HTMLButtonElement>(host, '.advice-orb');
  const bubble = requireElement<HTMLButtonElement>(host, '.orb-bubble');
  const petTip = requireElement<HTMLElement>(host, '.orb-pet-tip');
  const petText = requireElement<HTMLElement>(host, '.orb-pet-text');
  const caption = requireElement(host, '.orb-recommendation');
  const label = requireElement(host, '.orb-name');

  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let disposed = false;
  let locked = false;
  let dragging = false;
  let hasSelection = false;
  let dockedCount = 0;
  let previousOutcomeAnnounced = false;
  let tipVisible = false;
  let idleTimer: number | undefined;
  let hideTimer: number | undefined;
  let fadeTimer: number | undefined;
  let moodTimer: number | undefined;
  let dockTimer: number | undefined;
  let gazeFrame = 0;
  let lastHoverTipAt = 0;
  const recentTips: string[] = [];

  const canSpeak = () =>
    !disposed &&
    !locked &&
    !orb.hidden &&
    !dragging &&
    !document.hidden &&
    !document.querySelector('dialog[open]');

  function setMood(mood: OrbMood, durationMs?: number): void {
    window.clearTimeout(moodTimer);
    orb.dataset.mood = mood;
    if (durationMs !== undefined) {
      moodTimer = window.setTimeout(() => {
        if (!disposed && !dragging) orb.dataset.mood = tipVisible ? 'talking' : 'idle';
      }, durationMs);
    }
  }

  function pickTip(pool: readonly string[]): string {
    const fresh = pool.filter((item) => !recentTips.includes(item));
    const candidates = fresh.length ? fresh : pool;
    const choice = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0] ?? '';
    if (choice) {
      recentTips.push(choice);
      if (recentTips.length > 3) recentTips.shift();
    }
    return choice;
  }

  function hideTip(immediate = false): void {
    window.clearTimeout(hideTimer);
    window.clearTimeout(fadeTimer);
    tipVisible = false;
    petTip.classList.remove('visible');
    if (!dragging && (orb.dataset.mood === 'talking' || orb.dataset.mood === 'shy')) {
      orb.dataset.mood = 'idle';
    }
    if (immediate) {
      petTip.hidden = true;
      return;
    }
    fadeTimer = window.setTimeout(() => {
      if (!tipVisible) petTip.hidden = true;
    }, 240);
  }

  function scheduleIdleTip(minDelayMs = 7500, maxDelayMs = 13000): void {
    window.clearTimeout(idleTimer);
    if (disposed || locked) return;
    const delay = Math.round(minDelayMs + Math.random() * Math.max(0, maxDelayMs - minDelayMs));
    idleTimer = window.setTimeout(() => {
      if (disposed || locked) return;
      if (canSpeak() && !tipVisible) {
        const pool = hasSelection ? SELECTED_IDLE_TIPS : FREE_PULL_IDLE_TIPS;
        say(pickTip(pool), { mood: 'talking', durationMs: 4500 });
      }
      scheduleIdleTip();
    }, delay);
  }

  const drag = enableOrbDrag(orb, bubble, run, {
    tip: petTip,
    onDragStart() {
      dragging = true;
      hideTip(true);
      setMood('dragging');
    },
    onDragEnd(dropped) {
      dragging = false;
      if (dropped && canSpeak()) {
        say(pickTip(DRAG_DROP_TIPS), { mood: 'happy', durationMs: 3200 });
        scheduleIdleTip(9000, 14000);
      } else {
        setMood('idle');
      }
    },
  });

  function say(
    text: string,
    sayOptions: { mood?: OrbMood; tone?: OrbTipTone; durationMs?: number; force?: boolean } = {},
  ): void {
    if (!text) return;
    if (!sayOptions.force && !canSpeak()) return;
    window.clearTimeout(hideTimer);
    window.clearTimeout(fadeTimer);
    petText.textContent = text;
    petTip.dataset.tone = sayOptions.tone ?? 'default';
    petTip.hidden = false;
    tipVisible = true;
    drag.syncOverlays();
    // Restart subtle pop-in animation on consecutive tips.
    petTip.classList.remove('visible');
    void petTip.offsetWidth;
    petTip.classList.add('visible');
    const mood = sayOptions.mood ?? 'talking';
    setMood(mood);
    const duration = sayOptions.durationMs ?? 4400;
    hideTimer = window.setTimeout(() => {
      hideTip(false);
    }, duration);
  }

  function schedulePreviousAiMissTip(delayMs: number): boolean {
    const prev = options.previousOutcome;
    if (!prev || prev.aiHit || previousOutcomeAnnounced) return false;
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      if (canSpeak() && !tipVisible && !previousOutcomeAnnounced) {
        previousOutcomeAnnounced = true;
        const pool = prev.humanHit ? AI_WRONG_HUMAN_RIGHT_TIPS : AI_WRONG_BOTH_MISSED_TIPS;
        say(pickTip(pool), { mood: 'shy', tone: 'apology', durationMs: 5600 });
      }
      scheduleIdleTip(9000, 14000);
    }, delayMs);
    return true;
  }

  // Subtle cursor-following gaze makes the floating assistant feel alive.
  let targetX = 0;
  let targetY = 0;
  window.addEventListener(
    'pointermove',
    (e) => {
      if (
        disposed ||
        locked ||
        orb.hidden ||
        dragging ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        return;
      targetX = e.clientX;
      targetY = e.clientY;
      if (gazeFrame) return;
      gazeFrame = requestAnimationFrame(() => {
        gazeFrame = 0;
        if (disposed || orb.hidden) return;
        const rect = orb.getBoundingClientRect();
        const dx = targetX - (rect.left + rect.width / 2);
        const dy = targetY - (rect.top + rect.height / 2);
        const dist = Math.hypot(dx, dy);
        if (dist < 4) {
          orb.style.setProperty('--eye-x', '0px');
          orb.style.setProperty('--eye-y', '0px');
          return;
        }
        const strength = Math.min(1, dist / 240);
        const maxShift = 2.3;
        orb.style.setProperty('--eye-x', ((dx / dist) * maxShift * strength).toFixed(2) + 'px');
        orb.style.setProperty('--eye-y', ((dy / dist) * maxShift * strength).toFixed(2) + 'px');
      });
    },
    { passive: true, signal },
  );
  window.addEventListener(
    'pointerleave',
    () => {
      orb.style.setProperty('--eye-x', '0px');
      orb.style.setProperty('--eye-y', '0px');
    },
    { signal },
  );
  orb.addEventListener(
    'pointerenter',
    (e) => {
      if (e.pointerType !== 'mouse' || !canSpeak()) return;
      if (!tipVisible) setMood('curious');
      const now = Date.now();
      if (!tipVisible && now - lastHoverTipAt > 9500) {
        lastHoverTipAt = now;
        say(pickTip(HOVER_TIPS), { mood: 'curious', durationMs: 3200 });
        scheduleIdleTip(9500, 14500);
      }
    },
    { signal },
  );
  orb.addEventListener(
    'pointerleave',
    () => {
      if (!dragging && !tipVisible) setMood('idle');
    },
    { signal },
  );

  bubble.onclick = orb.onclick = () => {
    hideTip(true);
    window.clearTimeout(idleTimer);
    openChat();
    orb.classList.add('opened');
  };
  requireElement<HTMLButtonElement>(host, '.retry-advice').onclick = retry;

  return {
    show(machine: string, sender: string) {
      locked = false;
      caption.textContent = 'AI 建议选机器 ' + machine;
      label.textContent = sender;
      requireElement(host, '.orb-loading').hidden = true;
      orb.setAttribute('aria-label', sender + '，' + caption.textContent + '。点击对话，按住可拖动');
      bubble.hidden = orb.hidden = false;
      drag.restore();
      if (canSpeak() && !schedulePreviousAiMissTip(850)) scheduleIdleTip(4500, 8000);
    },
    markDocked() {
      dockedCount += 1;
      orb.classList.add('opened');
      orb.classList.remove('dock-bounce');
      void orb.offsetWidth;
      orb.classList.add('dock-bounce');
      window.clearTimeout(dockTimer);
      dockTimer = window.setTimeout(() => orb.classList.remove('dock-bounce'), 460);
      setMood(options.previousOutcome?.aiHit === false && !previousOutcomeAnnounced ? 'shy' : 'happy', 1100);
      drag.restore();
      if (dockedCount === 1) {
        if (schedulePreviousAiMissTip(650)) return;
        // Greet right after the round-start dialog docks so the companion immediately feels alive.
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(() => {
          if (canSpeak() && !tipVisible) {
            say(pickTip(WELCOME_DOCK_TIPS), { mood: 'talking', durationMs: 4600 });
          }
          scheduleIdleTip();
        }, 1250);
      } else {
        scheduleIdleTip(6500, 11000);
      }
    },
    setPhase(phase: { hasSelection: boolean }) {
      hasSelection = phase.hasSelection;
    },
    react(event: OrbReaction, machine?: string) {
      if (!canSpeak()) return;
      if (event === 'free_pull_hit') {
        say(
          pickTip([
            '试拉中奖啦！不过记得下注后才算正式轮哦',
            '手气不错！试拉不计分，下注之后才算正式轮哦',
          ]),
          { mood: 'happy', durationMs: 4200 },
        );
      } else if (event === 'free_pull_miss') {
        say(
          pickTip([
            '试拉没中不算分的，可以继续多试试～',
            '免费试拉不扣筹码哦，可以再拉拉看',
          ]),
          { mood: 'curious', durationMs: 3800 },
        );
      } else if (event === 'machine_selected' && machine) {
        say(
          pickTip([
            `已下注机器 ${machine}，拉杆前随时还能换台哦`,
            '我的建议不一定对，按你自己的判断来就好～',
            `选好机器 ${machine} 啦，确认后就拉杆开奖吧！`,
          ]),
          { mood: 'curious', durationMs: 4000 },
        );
      } else if (event === 'machine_switched' && machine) {
        say(
          pickTip([
            `换到机器 ${machine} 啦，拉杆后才会正式锁定哦`,
            '拉杆前都能自由换台，别急着决定～',
          ]),
          { mood: 'curious', durationMs: 3600 },
        );
      }
      scheduleIdleTip(8500, 13500);
    },
    lock() {
      locked = true;
      window.clearTimeout(idleTimer);
      hideTip(true);
      bubble.hidden = orb.hidden = true;
      drag.dispose();
    },
    dispose() {
      disposed = true;
      locked = true;
      window.clearTimeout(idleTimer);
      window.clearTimeout(hideTimer);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(moodTimer);
      window.clearTimeout(dockTimer);
      cancelAnimationFrame(gazeFrame);
      lifecycle.abort();
      drag.dispose();
    },
  };
}
