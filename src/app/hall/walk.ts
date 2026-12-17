import { contains, type Floor, nearest, route, walkable, type Exhibit, type Point } from "./floor";
import { createPainter, type Walker } from "./paint";

const directions: Record<string, number[]> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export function savePosition(key: string, { x, y, direction }: Point & { direction: number }) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ x, y, direction }));
  } catch {
    // Walking and interacting still work without browser storage.
  }
}

export function walk(
  canvas: HTMLCanvasElement,
  floor: Floor,
  positionKey: string,
  covers: (string | null)[],
  onNear: (item?: Exhibit) => void,
  onUse: (item: Exhibit) => void,
  onScene: (status: "ready" | "error") => void,
) {
  const { paint, camera, needsPaint, dispose } = createPainter(canvas, floor, covers, onScene);
  const walker: Walker = { x: 320, y: 268, direction: 0, step: 0 };
  try {
    const saved = JSON.parse(sessionStorage.getItem(positionKey) ?? "null");
    if (
      saved &&
      Number.isFinite(saved.x) &&
      Number.isFinite(saved.y) &&
      walkable(floor, saved) &&
      [0, 1, 2, 3].includes(saved.direction)
    ) {
      walker.x = saved.x;
      walker.y = saved.y;
      walker.direction = saved.direction;
    }
  } catch {
    // Storage may be disabled, or the saved position may be malformed.
  }
  function remember() {
    savePosition(positionKey, walker);
  }
  const keys = new Set<string>();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let path: Point[] = [];
  let destination: Exhibit | undefined, near: Exhibit | undefined, hover: Exhibit | undefined;
  let pointer: { id: number; start: Point } | null = null;
  let stick: { start: Point; end: Point } | null = null;
  let distance = 0,
    turn = 0,
    paused = false;
  let turning: Exhibit | undefined;

  // Losing focus releases held controls but should not cancel a chosen destination.
  function releaseControls() {
    keys.clear();
    pointer = null;
    stick = null;
    hover = undefined;
  }
  function stop() {
    releaseControls();
    path = [];
    destination = undefined;
  }
  function interact(item: Exhibit) {
    stop();
    remember();
    if (item.kind === "clock" && !reduced.matches) {
      turn = 0;
      turning = item;
    } else onUse(item);
  }
  function go(point: Point, item?: Exhibit) {
    stop();
    if (turning) return;
    if (item && item === nearest(floor, walker)) {
      interact(item);
      return;
    }
    path = route(floor, walker, point);
    if (path.length) destination = item;
  }
  function keydown(e: KeyboardEvent) {
    if (paused || turning || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "KeyE") {
      const item = nearest(floor, walker);
      if (item && !e.repeat) interact(item);
    } else if (Object.hasOwn(directions, e.code)) {
      e.preventDefault();
      keys.add(e.code);
      path = [];
      destination = undefined;
      hover = undefined;
    }
  }
  const keyup = (e: KeyboardEvent) => keys.delete(e.code);
  const local = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const world = ({ x, y }: Point) => ({
    x: camera.x + (x * camera.width) / canvas.clientWidth,
    y: camera.y + (y * camera.height) / canvas.clientHeight,
  });
  const pick = (point: Point) =>
    floor.exhibits.find(({ hit: [left, top, right, bottom] }) =>
      contains([left, top - 16, right, bottom], point),
    );
  function down(e: PointerEvent) {
    if (e.button !== 0 || paused || turning || pointer) return;
    stop();
    canvas.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, start: local(e) };
  }
  function move(e: PointerEvent) {
    const pos = local(e);
    if (!pointer) {
      hover = pick(world(pos));
      canvas.style.cursor = hover ? "pointer" : "crosshair";
      return;
    }
    if (pointer.id !== e.pointerId) return;
    const start = pointer.start;
    const dx = pos.x - start.x,
      dy = pos.y - start.y;
    const length = Math.hypot(dx, dy);
    if (length < 7 && !stick) return;
    const factor = 1 / Math.max(1, length / 33);
    stick = { start, end: { x: start.x + dx * factor, y: start.y + dy * factor } };
  }
  function up(e: PointerEvent) {
    if (!pointer || pointer.id !== e.pointerId) return;
    if (!stick) {
      const point = world(local(e)),
        item = pick(point);
      go(item ?? point, item);
    }
    pointer = null;
    stick = null;
  }
  function advance(dt: number) {
    const start = { x: walker.x, y: walker.y };
    const speed = dt * (path.length ? 164 : 122);
    if (path.length) {
      const point = path[0];
      const dx = point.x - walker.x,
        dy = point.y - walker.y;
      const d = Math.hypot(dx, dy);
      if (d <= speed) {
        walker.x = point.x;
        walker.y = point.y;
        path.shift();
        if (!path.length && destination) {
          walker.direction = 1;
          walker.step = 0;
          interact(destination);
          return;
        }
      } else {
        walker.x += (dx * speed) / d;
        walker.y += (dy * speed) / d;
      }
    } else {
      let dx = 0,
        dy = 0;
      if (stick) {
        dx = stick.end.x - stick.start.x;
        dy = stick.end.y - stick.start.y;
      }
      for (const key of keys) {
        dx += directions[key][0];
        dy += directions[key][1];
      }
      const d = Math.hypot(dx, dy);
      if (d > (stick ? 5 : 0)) {
        const x = walker.x + (dx * speed) / d,
          y = walker.y + (dy * speed) / d;
        if (walkable(floor, { x, y: walker.y })) walker.x = x;
        if (walkable(floor, { x: walker.x, y })) walker.y = y;
      }
    }
    const dx = walker.x - start.x,
      dy = walker.y - start.y;
    if (dx || dy) {
      walker.direction = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 3 : 2) : dy < 0 ? 1 : 0;
      distance += Math.hypot(dx, dy);
      walker.step = Math.floor(distance / 7) % 4;
    } else walker.step = 0;
  }
  let last = 0,
    lastPaint = 0,
    nextMotionFrame = 0,
    frame = 0;
  function draw(now: number) {
    lastPaint = now;
    const next = nearest(floor, walker);
    if (next !== near) {
      near = next;
      onNear(near);
    }
    paint(
      walker,
      reduced.matches ? 0 : now / 1000,
      turn * (2 - turn),
      hover ?? destination ?? near,
      path.at(-1),
      stick,
    );
  }
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    if (document.hidden || paused) {
      last = now;
      if (!document.hidden && needsPaint()) draw(now);
      return;
    }
    const active = turning || keys.size || stick || path.length || walker.step;
    if (!active) {
      last = now;
      if (!needsPaint() && now - lastPaint < 80) return;
    } else {
      // Keep the next deadline on the 60 Hz timeline instead of rounding every frame
      // to a whole display refresh (which would drop 144 Hz displays to 48 fps).
      if (now + 0.8 < nextMotionFrame) return;
      if (now - nextMotionFrame > 1000 / 60) nextMotionFrame = now;
      nextMotionFrame += 1000 / 60;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (turning) {
      turn = Math.min(1, turn + dt / 0.76);
      if (turn === 1) {
        onUse(turning);
        turning = undefined;
      }
    } else advance(dt);
    draw(now);
  }
  frame = requestAnimationFrame(tick);
  const events = new AbortController();
  const options = { signal: events.signal };
  window.addEventListener("keydown", keydown, options);
  window.addEventListener("keyup", keyup, options);
  window.addEventListener("pagehide", remember, options);
  window.addEventListener("blur", releaseControls, options);
  canvas.addEventListener("pointerdown", down, options);
  canvas.addEventListener("pointermove", move, options);
  canvas.addEventListener("pointerup", up, options);
  canvas.addEventListener("pointercancel", releaseControls, options);
  return {
    visit(item: Exhibit) {
      if (!paused) go(item, item);
    },
    jump(item: Exhibit) {
      stop();
      walker.x = item.x;
      walker.y = item.y;
      walker.direction = 1;
      walker.step = 0;
      remember();
      draw(performance.now());
      onUse(item);
    },
    pause(value: boolean) {
      paused = value;
      if (value) {
        turning = undefined;
        turn = 0;
        releaseControls();
      }
    },
    destroy() {
      remember();
      events.abort();
      cancelAnimationFrame(frame);
      dispose();
    },
  };
}
