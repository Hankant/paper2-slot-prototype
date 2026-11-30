/** Shared cabinet shell for free pulls and formal rounds. */
export function slotCabinet(id: string, reels: string, controls: string, showPullCounts = false): string {
  return `${showPullCounts ? '<div class="machine-pull-counts"><span>总拉动次数 <b data-pull-count>0</b></span><span>中奖次数 <b data-win-count>0</b></span></div>' : ''}<div class="cabinet-crown"><span class="crown-line"></span><span>NO. ${id}</span><span class="crown-line"></span></div>
    <div class="cabinet-header"><span class="engraving">PREDICTION</span><h2>机器 ${id}</h2><span class="cabinet-led"></span></div>
    <div class="reel-frame"><div class="reel-windows">${reels}</div><div class="payline"><span>▸</span><span>◂</span></div></div>
    <div class="cabinet-controls">${controls}<div class="cabinet-grille"></div></div>
    <div class="cabinet-foot"><i></i><span>PREDICTION SERIES</span><i></i></div>`;
}

export function bindLeverPull(lever: HTMLButtonElement, pull: () => void): void {
  let startY: number | null = null;
  let dragged = false;
  function clear() {
    startY = null;
    lever.style.removeProperty('--lever-pull');
  }
  lever.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0 || lever.disabled) return;
    dragged = false;
    startY = event.clientY;
    lever.setPointerCapture(event.pointerId);
  };
  lever.onpointermove = (event) => {
    if (!event.isPrimary || startY === null) return;
    const movement = Math.min(38, Math.max(0, event.clientY - startY));
    lever.style.setProperty('--lever-pull', `${movement}px`);
  };
  lever.onpointerup = (event) => {
    if (!event.isPrimary) return;
    dragged = startY !== null && event.clientY - startY > 20;
    clear();
    if (dragged) pull();
  };
  lever.onpointercancel = clear;
  lever.onlostpointercapture = clear;
  lever.onclick = (event) => {
    if (dragged && event.detail > 0) {
      dragged = false;
      return;
    }
    pull();
  };
}
