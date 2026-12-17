import { gallery, type Floor, type Exhibit, type Point } from "./floor";

export type Walker = Point & { direction: number; step: number };
export type Camera = Point & { width: number; height: number };
const tau = 2 * Math.PI;

// Only the five public sprites can be shared across rooms. Private prints stay in their painter.
const sprites = new Map<string, HTMLImageElement>();
function sprite(name: string) {
  let image = sprites.get(name);
  if (!image) {
    image = new Image();
    image.src = "/hall/" + name + ".png";
    image.onerror = () => sprites.delete(name);
    sprites.set(name, image);
  }
  return image;
}

export function warmGallery() {
  sprite(gallery.room);
  sprite(gallery.objects);
}

function gear(c: CanvasRenderingContext2D, angle: number) {
  c.save();
  c.translate(320, 144);
  c.rotate(angle);
  for (let i = 0; i < 20; i++) {
    c.rotate(tau / 20);
    c.fillStyle = "#4f2424";
    c.fillRect(-3, -31, 6, 6);
    c.fillStyle = "#fac066";
    c.fillRect(-2, -31, 4, 6);
    c.fillStyle = "#fff2aa";
    c.fillRect(-2, -31, 4, 1);
  }
  for (const [radius, color] of [
    [27, "#6a3726"],
    [26, "#ffeb9a"],
    [24, "#d88535"],
    [22, "#ffcf6a"],
    [21, "#19353e"],
  ] as const) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(0, 0, radius, 0, tau);
    c.fill();
  }
  for (let i = 0; i < 12; i++) {
    c.rotate(tau / 12);
    c.fillStyle = "#f4bd60";
    c.fillRect(-1, -20, 2, 4);
  }
  c.rotate(-angle * 2);
  for (let i = 0; i < 8; i++) {
    c.rotate(tau / 8);
    c.fillStyle = i % 2 ? "#cf8035" : "#ffe296";
    c.beginPath();
    c.moveTo(-4, 0);
    c.lineTo(0, i % 2 ? -12 : -17);
    c.lineTo(4, 0);
    c.fill();
  }
  c.fillStyle = "#b34722";
  c.fillRect(-3, -3, 6, 6);
  c.fillStyle = "#fff8b8";
  c.fillRect(-2, -2, 4, 4);
  c.restore();
}

export function createPainter(
  canvas: HTMLCanvasElement,
  floor: Floor,
  covers: (string | null)[],
  onScene: (status: "ready" | "error") => void,
) {
  const c = canvas.getContext("2d", { alpha: false })!;
  const [room, objects, sheet] = [floor.room, floor.objects, "walker"].map(sprite);
  let disposed = false;
  let ready = false;
  let dirty = true;
  Promise.all([room, objects, sheet].map((image) => image.decode())).then(
    () => {
      if (disposed) return;
      ready = true;
      dirty = true;
      onScene("ready");
    },
    () => {
      if (!disposed) onScene("error");
    },
  );

  const prints = covers.map((src, i) => {
    if (!src) return null;
    const img = new Image();
    const [left, top, right, bottom] = floor.prints[i];
    const tile = document.createElement("canvas");
    tile.width = right - left;
    tile.height = bottom - top;
    img.onload = () => {
      if (disposed) return;
      const ctx = tile.getContext("2d")!;
      const scale = Math.min(tile.width / img.naturalWidth, tile.height / img.naturalHeight);
      const w = Math.max(1, Math.round(scale * img.naturalWidth));
      const h = Math.max(1, Math.round(scale * img.naturalHeight));
      ctx.fillStyle = "#f6e4bf";
      ctx.fillRect(0, 0, tile.width, tile.height);
      ctx.drawImage(img, Math.floor((tile.width - w) / 2), Math.floor((tile.height - h) / 2), w, h);
      dirty = true;
    };
    img.src = src;
    return tile;
  });
  const camera: Camera = { x: 0, y: 0, width: 640, height: 384 };

  function resize() {
    dirty = true;
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    camera.height = canvas.height = Math.round(Math.min(384, 576 / aspect));
    camera.width = canvas.width = Math.round(camera.height * aspect);
    c.imageSmoothingEnabled = false;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  function player({ x, y, direction, step }: Walker) {
    x = Math.round(x);
    y = Math.round(y);
    c.fillStyle = "#27142688";
    c.beginPath();
    c.ellipse(x, y - 1, 11, 4, 0, 0, tau);
    c.fill();
    c.drawImage(sheet, step * 32, direction * 40, 32, 40, x - 16, y - 39, 32, 40);
  }
  function print(i: number) {
    const tile = prints[i];
    if (!tile) return;
    const [left, top] = floor.prints[i];
    c.drawImage(tile, left, top);
  }
  function paint(
    walker: Walker,
    seconds: number,
    turn: number,
    focus: Exhibit | undefined,
    target: Point | undefined,
    stick: { start: Point; end: Point } | null,
  ) {
    if (!ready) return;
    dirty = false;
    const { width, height } = camera;
    camera.x = Math.round(Math.max(0, Math.min(640 - width, walker.x - width / 2)));
    camera.y = Math.round(Math.max(0, Math.min(384 - height, walker.y - height * 0.74)));
    c.setTransform(1, 0, 0, 1, -camera.x, -camera.y);
    c.drawImage(room, 0, 0);
    prints.forEach((_, i) => {
      if (!floor.scenery.some((item) => item.frame === i)) print(i);
    });
    // Late-afternoon light from the high window, before foreground objects.
    c.save();
    c.globalAlpha = 0.055 + Math.sin(seconds * 0.54) * 0.017;
    const sun = c.createLinearGradient(320, 60, 264, 273);
    sun.addColorStop(0, "#fffbd7");
    sun.addColorStop(1, "#ffdf7200");
    c.fillStyle = sun;
    for (const x of [268, 300, 332]) {
      c.beginPath();
      c.moveTo(x, 61);
      c.lineTo(x + 27, 61);
      c.lineTo(x - 53, 270);
      c.lineTo(x - 118, 270);
      c.fill();
    }
    c.restore();
    if (target) {
      c.strokeStyle = "#ffedaa";
      c.beginPath();
      c.ellipse(target.x, target.y, 8, 4, 0, 0, tau);
      c.stroke();
    }
    let drawn = false;
    for (const {
      sprite: [x, y, right, bottom],
      clock,
      frame,
    } of floor.scenery) {
      if (!drawn && walker.y < bottom) {
        player(walker);
        drawn = true;
      }
      c.drawImage(objects, x, y, right - x, bottom - y, x, y, right - x, bottom - y);
      if (frame !== undefined) print(frame);
      if (clock) gear(c, seconds * 0.065 + turn * tau * 1.5);
      // Keep the walker readable through tall exhibits without flattening their depth.
      if (walker.y < bottom && walker.y > y && walker.x > x && walker.x < right) {
        c.globalAlpha = 0.74;
        player(walker);
        c.globalAlpha = 1;
      }
    }
    if (!drawn) player(walker);
    const strength = Math.sin(turn * Math.PI);
    const light = c.createRadialGradient(320, 144, 0, 320, 144, 55 + strength * 76);
    light.addColorStop(0, "rgba(255,228,121," + (0.15 + strength * 0.84) + ")");
    light.addColorStop(1, "#ffad3800");
    c.fillStyle = light;
    c.fillRect(184, 8, 272, 272);
    for (let i = 0; i < 75; i++) {
      const x = Math.round(55 + ((i * 167) % 530) + 6 * Math.sin(seconds * 0.45 + i));
      const y = Math.round(287 - ((i * 41 + seconds * (2 + (i % 4))) % 260));
      c.globalAlpha = 0.47 + 0.4 * Math.sin(seconds * 1.6 + i);
      c.fillStyle = "#fff6bb";
      c.fillRect(x, y, 1, 1);
    }
    c.globalAlpha = 1;
    for (const item of floor.exhibits) {
      const [l, t, r] = item.hit;
      const active = focus === item;
      const x = Math.round((l + r) / 2),
        y = t - 7 + Math.round(1.5 * Math.sin(seconds * 2 + x));
      const size = active ? 5 : 3;
      c.save();
      c.translate(x, y);
      c.rotate(Math.PI / 4);
      c.fillStyle = "#432728";
      c.fillRect(-size, -size, size * 2, size * 2);
      c.fillStyle = active ? "#fffed4" : "#ffdc80";
      c.fillRect(1 - size, 1 - size, size * 2 - 2, size * 2 - 2);
      if (active) {
        c.fillStyle = "#cb6e2e";
        c.fillRect(-2, -2, 4, 4);
      }
      c.restore();
    }
    if (stick) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      const scale = width / canvas.clientWidth;
      for (const point of [stick.start, stick.end]) {
        c.fillStyle = point === stick.start ? "#30222199" : "#ffeaa8dd";
        c.beginPath();
        c.arc(point.x * scale, point.y * scale, (point === stick.start ? 33 : 14) * scale, 0, tau);
        c.fill();
      }
    }
  }
  return {
    camera,
    paint,
    needsPaint: () => dirty && ready,
    dispose: () => {
      disposed = true;
      observer.disconnect();
    },
  };
}
