import assert from 'node:assert/strict';
import test from 'node:test';
import {
  contentRowOffsets,
  contentRowWindow,
  scrollTopWithAnchor,
  usualHeight,
} from './content-row-window.ts';

await test('content rows reserve the measured height of each name', () => {
  const offsets = contentRowOffsets([44, 64, 44, 64, 44], 4);
  assert.deepEqual(offsets, [0, 48, 116, 164, 232, 280]);
  assert.deepEqual(contentRowWindow(offsets, 116, 44, 0), {
    start: 2,
    end: 3,
    before: 116,
    after: 116,
  });
});
await test('content windows keep neighbours without losing variable space', () => {
  const offsets = contentRowOffsets([44, 64, 44, 64, 44], 4);
  assert.deepEqual(contentRowWindow(offsets, 116, 44, 1), {
    start: 1,
    end: 4,
    before: 48,
    after: 48,
  });
  assert.deepEqual(contentRowWindow([0], 0, 500, 8), {
    start: 0,
    end: 0,
    before: 0,
    after: 0,
  });
});

await test('anchoring keeps the next click target in place when the open note fits', () => {
  const view = {
    anchorTop: 878,
    previousTop: 818,
    rowTop: 788,
    rowBottom: 816,
    viewportHeight: 856,
  };
  assert.equal(scrollTopWithAnchor(view), 60);
  assert.equal(scrollTopWithAnchor({ ...view, rowTop: 59 }), null);
  assert.equal(scrollTopWithAnchor({ ...view, rowBottom: 917 }), null);
});

await test('a wrapped name does not set the height of the other rows', () => {
  assert.equal(usualHeight([68, 24, 24, 0, 24, 46]), 24);
  assert.equal(usualHeight([0]), null);
});
