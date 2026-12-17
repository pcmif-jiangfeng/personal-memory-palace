export type Point = { x: number; y: number };
export type Rect = [left: number, top: number, right: number, bottom: number];

// All coordinates are native pixels in the 640 × 384 hall. Collisions use feet,
// while picking uses the entire visible face of the exhibit.
export const scenery: { sprite: Rect; footprint: Rect; clock?: boolean }[] = [
  { sprite: [175, 135, 246, 216], footprint: [194, 194, 230, 216] },
  { sprite: [394, 135, 465, 216], footprint: [410, 194, 446, 216] },
  { sprite: [272, 90, 368, 222], footprint: [274, 188, 366, 224], clock: true },
  { sprite: [50, 157, 171, 253], footprint: [65, 214, 171, 253] },
  { sprite: [480, 150, 566, 253], footprint: [480, 214, 564, 253] },
  { sprite: [90, 280, 212, 316], footprint: [89, 289, 213, 318] },
  { sprite: [428, 280, 550, 316], footprint: [427, 289, 551, 318] },
];

export type Exhibit = Point & { label: string; hit: Rect } & (
    | { kind: "clock" | "desk" | "music" | "chapters" | "collection" }
    | { kind: "frame"; frame: number }
  );
export const frames = [162, 215, 425, 478];
export const exhibits: Exhibit[] = [
  { kind: "clock", label: "时间齿轮", x: 320, y: 248, hit: [278, 100, 362, 222] },
  { kind: "desk", label: "书桌", x: 120, y: 268, hit: [70, 180, 165, 250] },
  { kind: "music", label: "留声机", x: 520, y: 268, hit: [482, 158, 563, 250] },
  { kind: "chapters", label: "人生章节", x: 96, y: 168, hit: [65, 54, 126, 148] },
  { kind: "collection", label: "馆藏记忆", x: 544, y: 168, hit: [514, 54, 574, 148] },
  ...frames.map((x, frame): Exhibit => ({
    kind: "frame",
    label: "相框 0" + (frame + 1),
    x,
    y: 164,
    hit: [x - 25, 58, x + 25, 116],
    frame,
  })),
];

export function contains([left, top, right, bottom]: Rect, { x, y }: Point) {
  return x >= left && x <= right && y >= top && y <= bottom;
}

const limits: Rect = [60, 156, 580, 336];
export function walkable(p: Point) {
  return contains(limits, p) && !scenery.some((item) => contains(item.footprint, p));
}

export function nearest(p: Point) {
  let best: Exhibit | undefined;
  let range = 38;
  for (const exhibit of exhibits) {
    const d = Math.hypot(exhibit.x - p.x, exhibit.y - p.y);
    if (d < range) {
      best = exhibit;
      range = d;
    }
  }
  return best;
}

// A small visibility graph around the expanded furniture footprints keeps
// pointer walks continuous and lets the same paths work from either side.
const corners = scenery.flatMap(({ footprint: [l, t, r, b] }) => [
  { x: l - 1, y: t - 1 },
  { x: r + 1, y: t - 1 },
  { x: l - 1, y: b + 1 },
  { x: r + 1, y: b + 1 },
]);
function clear(a: Point, end: Point) {
  return !scenery.some(({ footprint: [l, t, r, b] }) => {
    const dx = end.x - a.x,
      dy = end.y - a.y;
    if (dx === 0 && (a.x < l || a.x > r)) return false;
    if (dy === 0 && (a.y < t || a.y > b)) return false;
    const nearX = dx === 0 ? -Infinity : ((dx > 0 ? l : r) - a.x) / dx;
    const farX = dx === 0 ? Infinity : ((dx > 0 ? r : l) - a.x) / dx;
    const nearY = dy === 0 ? -Infinity : ((dy > 0 ? t : b) - a.y) / dy;
    const farY = dy === 0 ? Infinity : ((dy > 0 ? b : t) - a.y) / dy;
    return Math.max(0, nearX, nearY) <= Math.min(1, farX, farY);
  });
}

export function route(start: Point, destination: Point) {
  const end = {
    x: Math.max(limits[0], Math.min(limits[2], destination.x)),
    y: Math.max(limits[1], Math.min(limits[3], destination.y)),
  };
  if (!walkable(end)) return [];
  if (clear(start, end)) return [end];
  const nodes = [start, end, ...corners];
  const distances = nodes.map(() => Infinity);
  const previous: number[] = [];
  const pending = new Set(nodes.keys());
  distances[0] = 0;
  while (pending.size) {
    let i = -1;
    for (const j of pending) if (i < 0 || distances[j] < distances[i]) i = j;
    if (!Number.isFinite(distances[i])) break;
    if (i === 1) {
      const path: Point[] = [];
      for (let j = 1; j !== 0; j = previous[j]) path.unshift(nodes[j]);
      return path;
    }
    pending.delete(i);
    for (const j of pending) {
      const distance = distances[i] + Math.hypot(nodes[j].x - nodes[i].x, nodes[j].y - nodes[i].y);
      if (distance < distances[j] && clear(nodes[i], nodes[j])) {
        distances[j] = distance;
        previous[j] = i;
      }
    }
  }
  return [];
}
