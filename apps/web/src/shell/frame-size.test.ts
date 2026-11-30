import assert from 'node:assert/strict';
import test from 'node:test';
import { framePlacement, panelWidth, readPanelSize } from './frame-size.ts';

await test('both default panels fit at 1280 pixels', () => {
  assert.deepEqual(framePlacement(1280, 688, 304, 288), {
    drawer: false,
    overlay: false,
  });
  assert.deepEqual(framePlacement(1279, 688, 304, 288), {
    drawer: false,
    overlay: true,
  });
  assert.equal(framePlacement(991, 688, 304, 288).drawer, true);
});

await test('a personal width keeps its pixels within the panel limits', () => {
  assert.equal(panelWidth('left', 385), 385);
  assert.equal(panelWidth('right', 40), 256);
  assert.equal(panelWidth('left', 600), 480);
});

await test('the left width accepts the old device preference', () => {
  assert.deepEqual(readPanelSize('left', '{"step":"wide","collapsed":true}'), {
    width: 336,
    collapsed: true,
  });
  assert.deepEqual(readPanelSize('right', null), {
    width: 288,
    collapsed: false,
  });
  assert.deepEqual(readPanelSize('left', '{"width":347}'), {
    width: 347,
    collapsed: false,
  });
});

await test('invalid stored preferences use the default width', () => {
  for (const value of ['', 'not json', '[]', '{"step":"huge"}', null, '7'])
    assert.deepEqual(readPanelSize('left', value), {
      width: 304,
      collapsed: false,
    });
});

await test('a wide drawer releases its reserved space for the side region', () => {
  assert.deepEqual(framePlacement(1000, 688, 480, 288), {
    drawer: true,
    overlay: false,
  });
});
