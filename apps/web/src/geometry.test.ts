import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  line,
  depth,
  readView,
  viewport,
  fixed,
  relative,
  viewParams,
  worldCell,
  cellWidth,
} from './geometry.js';

test('fast strokes stay connected in all directions', () => {
  const a = { x: 0, y: 0, z: 16 };
  for (const x of [0, 7, -13])
    for (const y of [0, -5, 18]) {
      const b = { x, y, z: 16 };
      const cells = Array.from(line(a, b));
      assert.deepEqual(cells[0], a);
      assert.deepEqual(cells.at(-1), b);
      cells.slice(1).forEach((cell, i) => {
        const last = cells[i]!;
        assert.equal(
          Math.max(Math.abs(Number(cell.x) - Number(last.x)), Math.abs(Number(cell.y) - Number(last.y))),
          1,
        );
      });
    }
});
test('zoom halves the brush size at powers of two', () => {
  assert.deepEqual([0.5, 1, 1.9, 2, 4, 8, 2 ** 22, 2 ** 1002].map(depth), [0, 0, 0, 1, 2, 3, 22, 1000]);
});
test('deep links keep subpixel positions and invalid views are bounded', () => {
  const view = readView(new URLSearchParams('x=123.0000001&y=-4&zoom=1048576'));
  assert.equal(relative(view.x), 123.0000001);
  assert.deepEqual(viewport(view, 0.01, 0.01), { left: 1, right: 1, top: -1, bottom: -1 });
  assert.deepEqual(readView(new URLSearchParams('x=NaN&y=-100000&zoom=bad')), {
    x: 0n,
    y: fixed(-2048),
    zoom: 1,
  });
});
test('oversized layers and raw zoom links both stop at layer 1000', () => {
  for (const query of ['depth=1001', 'depth=999999', 'zoom=1e305', 'zoom=1e999']) {
    assert.equal(readView(new URLSearchParams(query)).zoom, 2 ** 1000);
  }
});
test('a shared link keeps neighboring cells distinct at layer 1000', () => {
  const view = readView(new URLSearchParams('x=-2031&y=2031&depth=1000'));
  const a = worldCell(view, 1000);
  view.x -= 3n * cellWidth(1000);
  view.y += cellWidth(1000);
  assert.deepEqual(readView(viewParams(view)), view);
  const b = worldCell(view, 1000);
  const cells = Array.from(line(a, b));
  assert.equal(cells.length, 4);
  assert.deepEqual(cells.at(-1), b);
  assert.equal(BigInt(a.x) - BigInt(b.x), 3n);
  assert.equal(BigInt(b.y) - BigInt(a.y), 1n);
});
