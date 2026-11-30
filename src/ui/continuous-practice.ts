import './continuous-practice.css';
import { requireElement } from './atelier/dom.js';
import { symbol } from './atelier/symbols.js';

const faces = ['cherry', 'lemon', 'bell'] as const;
type Face = (typeof faces)[number];
type Stops = [Face, Face, Face];
const pick = (): Face => faces[Math.floor(Math.random() * 3)] ?? 'bell';
function chooseStops(hit: boolean): Stops {
  const first = pick();
  if (hit) return [first, first, first];
  let stops: Stops;
  do {
    stops = [pick(), pick(), pick()];
  } while (stops[0] === stops[1] && stops[1] === stops[2]);
  return stops;
}
function previousStops(last?: Attempt): Stops {
  if (
    Array.isArray(last?.stops) &&
    last.stops.length === 3 &&
    last.stops.every((f) => faces.includes(f))
  )
    return last.stops;
  // Legacy sessions displayed the same fixed triple on every win.
  return last && last.machine === last.winner ? ['cherry', 'cherry', 'cherry'] : [...faces];
}
async function spinReels(cabinet: HTMLElement, from: Stops, to: Stops) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  await Promise.all(
    Array.from(cabinet.querySelectorAll<HTMLElement>('.reel'), async (reel, i) => {
      const end = to[i] ?? 'bell';
      if (reduced) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        reel.innerHTML = symbol(end);
        return;
      }
      const start = faces.indexOf(from[i] ?? 'cherry');
      const steps = 6 + i * 3 + ((faces.indexOf(end) - start + 3) % 3);
      const belt = document.createElement('div');
      belt.className = 'practice-reel-belt';
      belt.innerHTML = Array.from(
        { length: steps + 1 },
        (_, n) =>
          '<div class="practice-reel-cell">' + symbol(faces[(start + n) % 3] ?? 'bell') + '</div>',
      ).join('');
      reel.replaceChildren(belt);
      const anim = belt.animate(
        [{ transform: 'translateY(0)' }, { transform: 'translateY(-' + steps * 100 + '%)' }],
        { duration: 1050 + i * 310, easing: 'cubic-bezier(.32,0,.37,1)', fill: 'forwards' },
      );
      await anim.finished;
      reel.innerHTML = symbol(end);
      anim.cancel();
    }),
  );
}
type Machine = 'A' | 'B' | 'C';
interface Attempt {
  machine: Machine;
  winner: Machine;
  stops?: Stops;
}
interface PracticeState {
  version: 1;
  deck: Machine[];
  attempts: Attempt[];
}
const ids: Machine[] = ['A', 'B', 'C'];
const PRACTICE_LIMIT = 5;
const key = 'paper2-continuous-practice-v1';
const fresh = (): PracticeState => ({ version: 1, deck: [], attempts: [] });
let state = fresh();
let storageAvailable = true;
try {
  const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
  if (saved && typeof saved === 'object') {
    const s = saved as PracticeState;
    if (
      s.version === 1 &&
      Array.isArray(s.deck) &&
      s.deck.every((x) => ids.includes(x)) &&
      Array.isArray(s.attempts) &&
      s.attempts.every((x) => x && ids.includes(x.machine) && ids.includes(x.winner)) &&
      s.attempts.length <= s.deck.length &&
      s.attempts.every((x, i) => x.winner === s.deck[i])
    )
      state = { ...s, attempts: s.attempts.slice(0, PRACTICE_LIMIT) };
  }
} catch {
  storageAvailable = false;
}
const persist = () => {
  try {
    sessionStorage.setItem(key, JSON.stringify(state));
  } catch {
    storageAvailable = false;
  }
};
// Illustrative winner composition only; not approved experiment conditions.
function extendDeck() {
  const block: Machine[] = [
    ...Array<Machine>(10).fill('A'),
    ...Array<Machine>(6).fill('B'),
    ...Array<Machine>(4).fill('C'),
  ];
  for (let i = block.length - 1; i > 0; i--) {
    const sample = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
    const j = Math.floor((sample / 4294967296) * (i + 1));
    const left = block[i];
    const right = block[j];
    if (left && right) [block[i], block[j]] = [right, left];
  }
  state.deck.push(...block);
  persist();
}
const root = document.querySelector<HTMLElement>('#paper2-immersive-root') ?? document.body;
root.innerHTML = `<div class="practice-room">
<header class="room-header"><a href="./preview-immersive.html">p. <span>PREDICTION LAB</span></a><span class="room-badge">连续试玩 · 交互原型</span></header>
<main><div class="room-intro"><div><p class="room-kicker">先熟悉它们，再做你的选择</p><h1>选一台，拉一下。</h1><p>拉动你看好的机器，看看这次能否中奖。<br>三台机器共用 5 次试玩机会，可以继续玩同一台，也可以随时换台。</p></div><div class="session-count"><strong id="pull-count">0</strong><span id="remaining-count"></span><span>三台共用 · 不计正式成绩</span></div></div>
<div class="room-status" role="status" aria-live="polite">向下拉动红色手柄，或直接点击它。</div>
<section class="room-machines" aria-label="三台试玩机器">${ids.map((id, i) => `<article class="cabinet" data-machine="${id}"><div class="cabinet-top"><span>NO. ${id}</span><span class="cabinet-light"></span></div><h2>机器 ${id}</h2><div class="cabinet-reels" aria-label="机器 ${id} 转轮">${['cherry', 'lemon', 'bell'].map((s) => `<div class="reel">${symbol(s)}</div>`).join('')}</div><div class="cabinet-result" id="result-${id}">等你来试</div><div class="cabinet-grille"></div><button class="machine-lever" aria-label="拉动机器 ${id}" data-id="${id}"><span class="lever-track"></span><span class="lever-handle"></span><span class="lever-caption">拉动 ${id}</span></button><div class="cabinet-foot">${['THE ORCHARD', 'THE GROVE', 'THE GARDEN'][i]}</div><section class="machine-memory"><div><span>你的试玩</span><b id="stats-${id}">尚未试玩</b></div><div class="memory-dots" id="history-${id}" aria-label="机器 ${id} 最近试玩结果"></div></section></article>`).join('')}</section>
<section class="room-record" aria-label="你的试玩记录"><div><h2>你的试玩记录</h2><p id="personal-wins"></p></div><div id="personal-history" class="winner-history"></div></section>
<footer class="room-footer"><span id="storage-note"></span><a href="./preview-immersive.html">返回原实验流程 →</a></footer>
<details class="prototype-note"><summary>原型说明</summary><p>这是独立的交互试玩，不上传实验数据。三台机器合计最多试玩 5 次，当前使用演示剧本的前 5 次结果。演示剧本每 20 次包含 A 中奖 10 次、B 中奖 6 次、C 中奖 4 次，顺序随机；这些比例尚未确认为正式条件。当前未接入 AI 或正式问卷，试玩是否足以形成认识仍需预试确认。</p></details>
</main></div>`;
const el = <T extends HTMLElement>(s: string) => requireElement<T>(root, s);
let busy = false;
function update() {
  el('#pull-count').textContent = `${state.attempts.length} / ${PRACTICE_LIMIT}`;
  const remaining = Math.max(0, PRACTICE_LIMIT - state.attempts.length);
  el('#remaining-count').textContent = `剩余 ${remaining} 次试玩`;
  root.querySelectorAll<HTMLButtonElement>('.machine-lever').forEach((b) => {
    b.disabled = busy || remaining === 0;
  });
  if (remaining === 0)
    el('.room-status').textContent = '5 次试玩已结束。你可以查看各台机器的试玩记录。';
  for (const id of ids) {
    const attempts = state.attempts.filter((a) => a.machine === id);
    const last = attempts.at(-1);
    if (last) {
      const hit = last.machine === last.winner;
      el(`#result-${id}`).textContent = hit ? '中奖了！' : '未中奖';
    }
    el(`#stats-${id}`).textContent = attempts.length
      ? `${attempts.filter((a) => a.winner === id).length} 次中奖 / ${attempts.length} 次试玩`
      : '尚未试玩';
    el(`#history-${id}`).innerHTML = attempts
      .slice(-12)
      .map(
        (a) =>
          `<span class="memory-dot ${a.winner === id ? 'hit' : ''}" title="${a.winner === id ? '中奖' : '未中奖'}">${a.winner === id ? '●' : '−'}</span>`,
      )
      .join('');
  }
  const wins = state.attempts.filter((a) => a.machine === a.winner).length;
  const winRate = state.attempts.length
    ? `${Math.round((wins / state.attempts.length) * 100)}%`
    : '—';
  el('#personal-wins').textContent =
    `累计中奖 ${wins} 次 · 已试玩 ${state.attempts.length} 次 · 获胜率 ${winRate} · 不计正式积分`;
  el('#personal-history').innerHTML =
    state.attempts
      .map((a, i) => {
        const hit = a.machine === a.winner;
        return `<span class="personal-result ${hit ? 'hit' : ''}">第 ${i + 1} 次 · ${a.machine} · ${hit ? '中奖' : '未中奖'}</span>`;
      })
      .join('') || '<span class="empty-record">试玩后，你的中奖记录会显示在这里。</span>';
  el('#storage-note').textContent = storageAvailable
    ? '本标签页保留试玩记录，刷新可继续。'
    : '浏览器存储不可用，本次记录仅保留至刷新前。';
}
async function pull(id: Machine) {
  if (busy || state.attempts.length >= PRACTICE_LIMIT) return;
  busy = true;
  root.querySelectorAll<HTMLButtonElement>('.machine-lever').forEach((b) => {
    b.disabled = true;
  });
  if (state.attempts.length >= state.deck.length) extendDeck();
  const winner = state.deck[state.attempts.length];
  if (!winner) throw new Error('试玩剧本缺失');
  const cabinet = el(`[data-machine="${id}"]`);
  root.querySelectorAll('.cabinet').forEach((c) => c.classList.remove('last-win', 'last-play'));
  cabinet.classList.add('spinning', 'last-play');
  el('.room-status').textContent = `机器 ${id} 正在转动…`;
  el(`#result-${id}`).textContent = '转动中';
  const hit = id === winner;
  const from = previousStops(state.attempts.filter((a) => a.machine === id).at(-1));
  const stops = chooseStops(hit);
  state.attempts.push({ machine: id, winner, stops });
  persist();
  await spinReels(cabinet, from, stops);
  cabinet.classList.remove('spinning');
  cabinet.classList.toggle('last-win', hit);
  el(`#result-${id}`).textContent = hit ? '中奖了！' : '未中奖';
  el('.room-status').textContent = hit
    ? `机器 ${id} 中奖了！继续拉它，或者试试另一台。`
    : `未中奖。可以继续拉动这台机器，或试试另一台。`;
  busy = false;
  update();
}
root.querySelectorAll<HTMLButtonElement>('.machine-lever').forEach((button) => {
  const id = button.dataset.id as Machine;
  let startY: number | null = null;
  button.addEventListener('click', () => {
    void pull(id);
  });
  button.addEventListener('pointerdown', (e) => {
    if (busy || state.attempts.length >= PRACTICE_LIMIT) return;
    startY = e.clientY;
    button.setPointerCapture(e.pointerId);
  });
  button.addEventListener('pointermove', (e) => {
    if (startY === null) return;
    button.style.setProperty('--pull', `${Math.min(65, Math.max(0, e.clientY - startY))}px`);
  });
  const release = (e: PointerEvent) => {
    const distance = startY === null ? 0 : e.clientY - startY;
    startY = null;
    button.style.removeProperty('--pull');
    if (e.type === 'pointerup' && distance > 24) void pull(id);
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', () => {
    startY = null;
    button.style.removeProperty('--pull');
  });
});
for (const id of ids) {
  const stops = previousStops(state.attempts.filter((a) => a.machine === id).at(-1));
  el(`[data-machine="${id}"] .cabinet-reels`)
    .querySelectorAll('.reel')
    .forEach((reel, i) => {
      reel.innerHTML = symbol(stops[i] ?? 'bell');
    });
}
update();
