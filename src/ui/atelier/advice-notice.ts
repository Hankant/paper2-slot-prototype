import { requireElement } from './dom.js';
import { enableOrbDrag } from './orb-drag.js';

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
export function mountAdviceNotice(host: HTMLElement, run: object, openChat: () => void, retry: () => void) {
  host.innerHTML = `<div class="recommendation-line">
    <h1 aria-live="polite">
      <span class="orb-loading">正在获取 AI 建议…</span>
      <button type="button" class="advice-orb" aria-haspopup="dialog" title="点击对话，按住可拖动" hidden>${avatar}</button>
      <button type="button" class="orb-bubble" aria-haspopup="dialog" hidden>
        <span class="orb-recommendation"></span>
        <span class="orb-caption"><span class="orb-name"></span><span>点击查看AI分析</span></span>
      </button>
    </h1>
    <button type="button" class="retry-advice" hidden>重新加载建议</button>
  </div>
  <p class="intro-copy"></p>`;
  const orb = requireElement<HTMLButtonElement>(host, '.advice-orb');
  const bubble = requireElement<HTMLButtonElement>(host, '.orb-bubble');
  const drag = enableOrbDrag(orb, bubble, run);
  const caption = requireElement(host, '.orb-recommendation');
  const label = requireElement(host, '.orb-name');
  bubble.onclick = orb.onclick = () => {
    openChat();
    orb.classList.add('opened');
  };
  requireElement<HTMLButtonElement>(host, '.retry-advice').onclick = retry;
  return {
    show(machine: string, sender: string) {
      caption.textContent = 'AI 建议选机器 ' + machine;
      label.textContent = sender;
      requireElement(host, '.orb-loading').hidden = true;
      orb.setAttribute('aria-label', sender + '，' + caption.textContent + '。点击对话，按住可拖动');
      bubble.hidden = orb.hidden = false;
      drag.restore();
    },
    markDocked() {
      orb.classList.add('opened');
      orb.classList.remove('dock-bounce');
      void orb.offsetWidth;
      orb.classList.add('dock-bounce');
      drag.restore();
    },
    lock() {
      bubble.hidden = orb.hidden = true;
      drag.dispose();
    },
    dispose: drag.dispose,
  };
}
