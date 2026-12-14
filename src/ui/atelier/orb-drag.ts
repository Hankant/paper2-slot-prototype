type Point = { x: number; y: number };
// The same run spans the eight rounds. Never share a position with another participant.
const placements = new WeakMap<object, Point>();

export function enableOrbDrag(orb: HTMLButtonElement, bubble: HTMLButtonElement, run: object) {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let drag: { id: number; start: Point; origin: Point } | undefined;
  let moved = false;
  let frame = 0;

  function syncBubble(orbPos: Point, orbSize: number): void {
    if (bubble.hidden) return;
    const margin = 10;
    const gap = 8;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const bw = bubble.offsetWidth || 120;
    const bh = bubble.offsetHeight || 44;
    // Align horizontally to the orb's right edge when docked on the right, or centered otherwise, clamped inside viewport.
    const preferRightEdge = orbPos.x + orbSize / 2 > vw / 2;
    const rawX = preferRightEdge ? orbPos.x + orbSize - bw : orbPos.x;
    const bx = Math.max(margin, Math.min(rawX, vw - bw - margin));
    // Place directly below the orb; flip above if near the bottom edge.
    const belowY = orbPos.y + orbSize + gap;
    const aboveY = orbPos.y - bh - gap;
    const by =
      belowY + bh <= vh - margin
        ? belowY
        : Math.max(margin, Math.min(aboveY, vh - bh - margin));
    bubble.style.left = bx + 'px';
    bubble.style.top = by + 'px';
    bubble.dataset.side = by < orbPos.y ? 'above' : 'below';
  }

  function defaultSidePoint(size: number): Point {
    const margin = document.documentElement.clientWidth <= 600 ? 10 : 16;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    // Dock cleanly on the right side, vertically aligned in the upper-middle safe zone.
    const x = vw - size - margin;
    const y = Math.max(96, Math.min(Math.round(vh * 0.3), 260));
    return { x, y };
  }

  function position(point: Point, avoidControls: boolean): Point {
    const margin = 10;
    const size = orb.offsetWidth || 64;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const right = Math.max(margin, vw - size - margin);
    const bottom = Math.max(margin, vh - size - margin);
    const clampX = (x: number) => Math.max(margin, Math.min(x, right));
    const clampY = (y: number) => Math.max(margin, Math.min(y, bottom));
    let x = clampX(point.x);
    let y = clampY(point.y);
    if (avoidControls) {
      const blocked = Array.from(
        document.querySelectorAll(
          '.machine-select, .formal-lever, .test-dock, .test-dock-collapsed',
        ),
        (el) => el.getBoundingClientRect(),
      ).filter((r) => r.width && r.height && r.bottom > 0 && r.top < vh);
      // Choose the nearest free spot on release, leaving controls usable even after scrolling.
      const xs = [x, right, margin, ...blocked.flatMap((r) => [r.left - size - margin, r.right + margin])];
      const ys = [y, ...blocked.flatMap((r) => [r.top - size - margin, r.bottom + margin])];
      const free = (p: Point) =>
        blocked.every(
          (r) =>
            p.x + size + margin <= r.left ||
            p.x >= r.right + margin ||
            p.y + size + margin <= r.top ||
            p.y >= r.bottom + margin,
        );
      const distance = (p: Point) => (x - p.x) ** 2 + (y - p.y) ** 2;
      const nearest = xs
        .flatMap((left) => ys.map((top) => ({ x: clampX(left), y: clampY(top) })))
        .filter(free)
        .sort((a, b) => distance(a) - distance(b))[0];
      if (nearest) ({ x, y } = nearest);
    }
    orb.style.left = x + 'px';
    orb.style.top = y + 'px';
    syncBubble({ x, y }, size);
    return { x, y };
  }

  function place(): void {
    if (drag || orb.hidden) return;
    const size = orb.offsetWidth || 64;
    const saved = placements.get(run);
    if (saved) {
      orb.classList.add('detached');
      position(saved, true);
    } else {
      position(defaultSidePoint(size), true);
    }
  }

  function schedulePlace(): void {
    if (drag || orb.hidden) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(place);
  }

  window.addEventListener('resize', schedulePlace, { signal });
  window.addEventListener('scroll', schedulePlace, { passive: true, signal });
  orb.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary || e.button !== 0 || drag) return;
      const rect = orb.getBoundingClientRect();
      drag = {
        id: e.pointerId,
        start: { x: e.clientX, y: e.clientY },
        origin: { x: rect.left, y: rect.top },
      };
      moved = false;
      orb.setPointerCapture(e.pointerId);
    },
    { signal },
  );
  orb.addEventListener(
    'pointermove',
    (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.start.x;
      const dy = e.clientY - drag.start.y;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      orb.classList.add('detached', 'dragging');
      position({ x: drag.origin.x + dx, y: drag.origin.y + dy }, false);
    },
    { signal },
  );
  function finish(e: PointerEvent): void {
    if (!drag || drag.id !== e.pointerId) return;
    const { origin, start } = drag;
    drag = undefined;
    if (!moved) return;
    orb.classList.remove('dragging');
    if (e.type === 'pointerup') {
      placements.set(
        run,
        position(
          {
            x: origin.x + e.clientX - start.x,
            y: origin.y + e.clientY - start.y,
          },
          true,
        ),
      );
    } else {
      place();
    }
  }
  orb.addEventListener('pointerup', finish, { signal });
  orb.addEventListener('pointercancel', finish, { signal });
  orb.addEventListener('lostpointercapture', finish, { signal });
  orb.addEventListener(
    'click',
    (e) => {
      if (moved && e.detail !== 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    { capture: true, signal },
  );
  return {
    restore: place,
    dispose() {
      cancelAnimationFrame(frame);
      lifecycle.abort();
    },
  };
}
