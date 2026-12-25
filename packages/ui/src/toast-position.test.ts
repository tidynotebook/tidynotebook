import assert from 'node:assert/strict';
import test from 'node:test';
import { toastEdge } from './toast-position.ts';

const screen = { top: 0, bottom: 740 };

await test('a notice stands at the foot of the screen with no sheet', () => {
  assert.equal(toastEdge(screen, 94, [], []), 740);
});

await test('a notice stands above a sheet when it fits there', () => {
  assert.equal(toastEdge(screen, 94, [{ top: 118, height: 622 }], []), 118);
  // The sheet still slides in, so its top is lower than its last place.
  assert.equal(toastEdge(screen, 94, [{ top: 700, height: 622 }], []), 118);
  // The highest of two sheets counts.
  const two = [
    { top: 118, height: 622 },
    { top: 440, height: 300 },
  ];
  assert.equal(toastEdge(screen, 94, two, []), 118);
});

await test('a notice stands above the footer of a sheet that leaves no room', () => {
  const sheet = [{ top: 60, height: 680 }];
  const footer = [{ top: 670, height: 70 }];
  assert.equal(toastEdge(screen, 94, sheet, footer), 670);
  assert.equal(toastEdge(screen, 94, sheet, []), 740);
});

await test('a notice reads the area above the keyboard', () => {
  const area = { top: 40, bottom: 420 };
  const sheet = [{ top: 220, height: 200 }];
  assert.equal(toastEdge(area, 94, sheet, []), 220);
  assert.equal(toastEdge(area, 181, sheet, []), 420);
});
