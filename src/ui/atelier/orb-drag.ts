type Point = { x: number; y: number };
// The same run spans the eight rounds. Never share a position with another participant.
const placements = new WeakMap<object, Point>();

export function enableOrbDrag(orb: HTMLButtonElement, run: object) {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let drag: { id: number; start: Point; origin: Point } | undefined;
  let moved = false;
  let frame = 0;

  function position(point: Point, avoidControls: boolean) {
    const margin = 10;
    const size = orb.offsetWidth;
    const right = document.documentElement.clientWidth - size - margin;
    const bottom = window.innerHeight - size - margin;
    const clampX = (x: number) => Math.max(margin, Math.min(x, right));
    const clampY = (y: number) => Math.max(margin, Math.min(y, bottom));
    let x = clampX(point.x);
    let y = clampY(point.y);
    if (avoidControls) {
      const blocked = Array.from(document.querySelectorAll(
        '.machine-select, .formal-lever, .orb-bubble, .test-dock, .test-dock-collapsed',
      ), (el) => el.getBoundingClientRect()).filter((r) =>
        r.width && r.height && r.bottom > 0 && r.top < window.innerHeight,
      );
      // Choose the nearest free spot on release, leaving the controls usable even after scrolling.
      const xs = [x, ...blocked.flatMap((r) => [r.left - size - margin, r.right + margin])];
      const ys = [y, ...blocked.flatMap((r) => [r.top - size - margin, r.bottom + margin])];
      const free = (p: Point) => blocked.every((r) =>
        p.x + size + margin <= r.left || p.x >= r.right + margin ||
        p.y + size + margin <= r.top || p.y >= r.bottom + margin,
      );
      const distance = (p: Point) => (x - p.x) ** 2 + (y - p.y) ** 2;
      const nearest = xs.flatMap((left) => ys.map((top) => ({ x: clampX(left), y: clampY(top) })))
        .filter(free).sort((a, b) => distance(a) - distance(b))[0];
      if (nearest) ({ x, y } = nearest);
    }
    orb.style.left = x + 'px';
    orb.style.top = y + 'px';
    return { x, y };
  }

  function restore() {
    const saved = placements.get(run);
    if (!saved || drag || orb.hidden) return;
    orb.classList.add('detached');
    position(saved, true);
  }
  function scheduleRestore() {
    if (!placements.has(run) || drag || orb.hidden) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(restore);
  }
  window.addEventListener('resize', scheduleRestore, { signal });
  window.addEventListener('scroll', scheduleRestore, { passive: true, signal });
  orb.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || drag) return;
    const rect = orb.getBoundingClientRect();
    drag = { id: e.pointerId, start: { x: e.clientX, y: e.clientY }, origin: { x: rect.left, y: rect.top } };
    moved = false;
    orb.setPointerCapture(e.pointerId);
  }, { signal });
  orb.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.start.x;
    const dy = e.clientY - drag.start.y;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    moved = true;
    orb.classList.add('detached', 'dragging');
    position({ x: drag.origin.x + dx, y: drag.origin.y + dy }, false);
  }, { signal });
  function finish(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    const { origin, start } = drag;
    drag = undefined;
    if (!moved) return;
    orb.classList.remove('dragging');
    if (e.type === 'pointerup') {
      placements.set(run, position({
        x: origin.x + e.clientX - start.x,
        y: origin.y + e.clientY - start.y,
      }, true));
    } else if (placements.has(run)) restore();
    else orb.classList.remove('detached');
  }
  orb.addEventListener('pointerup', finish, { signal });
  orb.addEventListener('pointercancel', finish, { signal });
  orb.addEventListener('lostpointercapture', finish, { signal });
  orb.addEventListener('click', (e) => {
    if (moved && e.detail !== 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, { capture: true, signal });
  return {
    restore,
    dispose() {
      cancelAnimationFrame(frame);
      lifecycle.abort();
    },
  };
}
