import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cellAt,
  chunkOf,
  MAX_DEPTH,
  credits,
  creditUnits,
  pixelPrice,
  formatCredits,
  pixelUnits,
  strokeUnits,
  validEdit,
  LIMIT,
} from './index.js';

test('a pixel divides into four children, also across negative coordinates', () => {
  for (const x of [-1, 0, 1])
    for (const y of [-1, 0, 1]) {
      for (const dx of [0, 1])
        for (const dy of [0, 1]) {
          const p = { x: x + dx / 2, y: y + dy / 2 };
          assert.deepEqual(cellAt(p, 0), { x, y, z: 0 });
          assert.deepEqual(cellAt(p, 1), { x: x * 2 + dx, y: y * 2 + dy, z: 1 });
        }
    }
});
test('extreme cells belong to the correct chunks and stay in bounds', () => {
  const bound = BigInt(LIMIT) << BigInt(MAX_DEPTH);
  const pixel = { x: String(-bound), y: String(bound - 1n), z: MAX_DEPTH, color: '#ffeedd' };
  assert.ok(validEdit(pixel));
  for (const y of [
    String(bound),
    String(-bound - 1n),
    Number(bound - 1n),
    '01',
    '1',
    '-0',
    '1.5',
    '2e20',
    null,
  ])
    assert.ok(!validEdit({ ...pixel, y }));
  assert.equal(chunkOf(-1, 20), -1);
  assert.equal(chunkOf(pixel.x, MAX_DEPTH), -32);
  assert.equal(chunkOf(pixel.y, MAX_DEPTH), 31);
});

test('each parent costs exactly four children, without a floor or rounding', () => {
  assert.deepEqual([0, 1, 2, 3].map(pixelPrice), [1, 0.25, 0.0625, 0.015625]);
  for (let z = 1; z <= MAX_DEPTH; z++) {
    assert.equal(pixelUnits(z) * 4n, pixelUnits(z - 1));
  }
  assert.ok(pixelUnits(1000) > 0n);
  for (const z of [5, 20, 591, 1000]) assert.equal(formatCredits(pixelPrice(z)), '<0.001');
  assert.equal(formatCredits(0), '0');
  assert.equal(formatCredits(0.001), '0.001');
  const mixed = strokeUnits([0, 1, 2, 2, 20, 1000].map((z) => ({ z })));
  assert.equal(mixed, creditUnits(1.375) + pixelUnits(20) + pixelUnits(1000));
  for (const amount of [mixed, pixelUnits(1000), creditUnits(100) - pixelUnits(1000), creditUnits(0.01)])
    assert.equal(creditUnits(JSON.parse(JSON.stringify(credits(amount)))), amount);
});
