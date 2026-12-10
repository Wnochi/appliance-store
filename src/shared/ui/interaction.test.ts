import test from 'node:test';
import assert from 'node:assert/strict';
import { chartTickIndices, tabDestination } from './interaction.ts';

test('keyboard tabs wrap in both directions and support Home and End', () => {
  assert.equal(tabDestination('ArrowRight', 2, 3), 0);
  assert.equal(tabDestination('ArrowLeft', 0, 3), 2);
  assert.equal(tabDestination('ArrowRight', 0, 3), 1);
  assert.equal(tabDestination('Home', 2, 3), 0);
  assert.equal(tabDestination('End', 0, 3), 2);
  assert.equal(tabDestination('ArrowRight', 0, 1), 0);
  assert.equal(tabDestination('Tab', 0, 3), null);
  assert.equal(tabDestination('ArrowRight', 0, 0), null);
  assert.equal(tabDestination('ArrowLeft', -1, 3), null);
});

test('chart ticks keep both endpoints without bunching up near the final month', () => {
  assert.deepEqual(chartTickIndices(0, 764), []);
  assert.deepEqual(chartTickIndices(1, 764), [0]);
  assert.equal(chartTickIndices(12, 764).length, 12);
  for (const months of [13, 24, 31, 36, 37]) {
    const ticks = chartTickIndices(months, 764);
    assert.equal(ticks[0], 0);
    assert.equal(ticks.at(-1), months - 1);
    assert(ticks.slice(1).every((tick, i) => (tick - ticks[i]) * 764 / (months - 1) >= 66));
  }
});
