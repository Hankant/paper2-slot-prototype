import { requireElement } from './dom.js';
import { enableOrbDrag } from './orb-drag.js';

export type OrbReaction =
  | 'free_pull'
  | 'machine_selected'
  | 'machine_switched';

const FREE_PULL_FLOW_TIPS = [
  '未下注前可先拉杆免费试拉，试拉不计积分',
  '点机柜下方「下注」并拉杆后，猜中才能获得积分',
  '免费试拉不消耗筹码，准备好后再下注',
  '点击悬浮球可随时重看本轮 AI 分析',
  '按住悬浮球可拖动位置，避免遮挡机柜',
] as const;

const SELECTED_FLOW_TIPS = [
  '拉动已下注机柜的拉杆后，本轮锁定并开奖计分',
  '拉杆前点击其他机柜的「下注」按钮仍可换台',
  '只有下注并拉杆确认后，猜中才能获得本轮积分',
  '点击悬浮球可随时重看本轮 AI 分析',
] as const;

const FIRST_DOCK_TIP = '未下注前可先免费试拉；点击「下注」并拉杆后才计入积分';

const avatar = `<span class="orb-core" aria-hidden="true">
  <svg viewBox="0 0 80 80" fill="none">
    <path d="M39 25v-9" stroke="#e7fff6" stroke-width="3.5" stroke-linecap="round"/>
    <circle cx="39" cy="13" r="4.5" fill="#ffdc84"/>
    <rect x="8" y="32" width="64" height="18" rx="8" fill="#9ce4c7"/>
    <path d="M15 40c0-14 8-20 25-20s25 6 25 20c0 13-8 20-24 20l-12 7 1-8C20 57 15 52 15 40Z" fill="#f7fffb"/>
    <rect x="21" y="28" width="38" height="24" rx="12" fill="#113f39"/>
    <path d="M31 37v4m18-4v4" stroke="#92ffdb" stroke-width="4" stroke-linecap="round"/>
    <path d="M36 44q4 4 8 0" stroke="#c1ffe2" stroke-width="2.2" stroke-linecap="round"/>
  </svg>
  <span class="orb-badge">1</span>
</span>`;

/** The recommendation stays visible even if the participant never opens the conversation. */
export function mountAdviceNotice(
  host: HTMLElement,
  run: object,
  openChat: () => void,
  retry: () => void,
) {
  host.innerHTML = `<div class="recommendation-line">
    <h1 aria-live="polite">
      <span class="orb-loading">正在获取 AI 建议…</span>
      <button type="button" class="advice-orb" aria-haspopup="dialog" title="点击查看AI分析，按住可拖动" hidden>${avatar}</button>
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
  const tip = requireElement<HTMLElement>(host, '.orb-pet-tip');
  const tipText = requireElement<HTMLElement>(host, '.orb-pet-text');
  const caption = requireElement(host, '.orb-recommendation');
  const label = requireElement(host, '.orb-name');

  let disposed = false;
  let locked = false;
  let dragging = false;
  let hasSelection = false;
  let dockedCount = 0;
  let tipVisible = false;
  let flowIndex = 0;
  let idleTimer: number | undefined;
  let hideTimer: number | undefined;
  let fadeTimer: number | undefined;
  let dockTimer: number | undefined;

  const canShowTip = () =>
    !disposed &&
    !locked &&
    !orb.hidden &&
    !dragging &&
    !document.hidden &&
    !document.querySelector('dialog[open]');

  function nextFlowTip(): string {
    const pool = hasSelection ? SELECTED_FLOW_TIPS : FREE_PULL_FLOW_TIPS;
    const message = pool[flowIndex % pool.length] ?? pool[0];
    flowIndex += 1;
    return message;
  }

  function hideTip(immediate = false): void {
    window.clearTimeout(hideTimer);
    window.clearTimeout(fadeTimer);
    tipVisible = false;
    tip.classList.remove('visible');
    if (immediate) {
      tip.hidden = true;
      return;
    }
    fadeTimer = window.setTimeout(() => {
      if (!tipVisible) tip.hidden = true;
    }, 240);
  }

  function scheduleFlowTip(delayMs = 9000): void {
    window.clearTimeout(idleTimer);
    if (disposed || locked) return;
    idleTimer = window.setTimeout(() => {
      if (disposed || locked) return;
      if (canShowTip() && !tipVisible) showTip(nextFlowTip(), 4600);
      scheduleFlowTip(9500);
    }, delayMs);
  }

  const drag = enableOrbDrag(orb, bubble, run, {
    tip,
    onDragStart() {
      dragging = true;
      hideTip(true);
    },
    onDragEnd() {
      dragging = false;
      scheduleFlowTip(8500);
    },
  });

  function showTip(text: string, durationMs = 4500): void {
    if (!text || !canShowTip()) return;
    window.clearTimeout(hideTimer);
    window.clearTimeout(fadeTimer);
    tipText.textContent = text;
    tip.hidden = false;
    tipVisible = true;
    drag.syncOverlays();
    tip.classList.remove('visible');
    void tip.offsetWidth;
    tip.classList.add('visible');
    hideTimer = window.setTimeout(() => hideTip(false), durationMs);
  }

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
      if (canShowTip()) scheduleFlowTip(5000);
    },
    markDocked() {
      dockedCount += 1;
      orb.classList.add('opened');
      orb.classList.remove('dock-bounce');
      void orb.offsetWidth;
      orb.classList.add('dock-bounce');
      window.clearTimeout(dockTimer);
      dockTimer = window.setTimeout(() => orb.classList.remove('dock-bounce'), 460);
      drag.restore();
      if (dockedCount === 1) {
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(() => {
          if (canShowTip() && !tipVisible) showTip(FIRST_DOCK_TIP, 4800);
          scheduleFlowTip(9000);
        }, 900);
      } else {
        scheduleFlowTip(8500);
      }
    },
    setPhase(phase: { hasSelection: boolean }) {
      hasSelection = phase.hasSelection;
    },
    react(event: OrbReaction, machine?: string) {
      if (!canShowTip()) return;
      if (event === 'free_pull') {
        showTip('刚才为免费试拉，不计积分；下注并拉杆后才算正式轮', 4400);
      } else if (event === 'machine_selected' && machine) {
        showTip(`已下注机器 ${machine}，拉杆后锁定并计分；拉杆前仍可换台`, 4200);
      } else if (event === 'machine_switched' && machine) {
        showTip(`已换到机器 ${machine}，拉动该机柜拉杆即可开奖计分`, 4000);
      }
      scheduleFlowTip(9500);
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
      window.clearTimeout(dockTimer);
      drag.dispose();
    },
  };
}
