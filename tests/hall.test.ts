import assert from "node:assert/strict";
import test from "node:test";
import { exhibits, nearest, route, walkable } from "../src/app/hall/floor.ts";

test("every hall exhibit has a reachable standing position from every other exhibit", () => {
  for (const exhibit of exhibits) {
    assert.equal(nearest(exhibit), exhibit);
    for (const from of [...exhibits, { x: 320, y: 268 }]) {
      let start = from;
      const path = route(start, exhibit);
      assert.deepEqual(path.at(-1), { x: exhibit.x, y: exhibit.y }, exhibit.label);
      for (const end of path) {
        const dx = end.x - start.x,
          dy = end.y - start.y;
        const samples = Math.ceil(Math.hypot(dx, dy));
        for (let i = 0; i < samples; i++) {
          assert.ok(
            walkable({ x: start.x + (dx * i) / samples, y: start.y + (dy * i) / samples }),
            "walk crosses furniture",
          );
        }
        start = end;
      }
    }
  }
});

test("walls limit movement, the clock blocks a direct crossing and open floor has no prompt", () => {
  const origin = { x: 320, y: 268 };
  assert.equal(nearest(origin)?.kind, "clock");
  assert.equal(nearest({ x: 260, y: 285 }), undefined);
  assert.deepEqual(route(origin, { x: 320, y: 205 }), []);
  assert.ok(route(origin, { x: 320, y: 165 }).length > 1);
  assert.deepEqual(route(origin, { x: -100, y: 268 }).at(-1), { x: 60, y: 268 });
});
