import assert from 'node:assert/strict';
import test from 'node:test';
import {
  framePlacement,
  panelWidth,
  readPanelSize,
  sideBand,
  sidePanelShown,
  taskListMinimum,
  toggleSidePanel,
} from './frame-size.ts';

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

await test('the side panel band follows the free main width', () => {
  // A task list keeps all three columns on a 1280 px laptop.
  assert.equal(sideBand(1280, taskListMinimum, 304, 288, false, false), 'wide');
  // A note needs its measure, so the same window is one band shorter.
  assert.equal(sideBand(1280, 704, 304, 288, false, false), 'medium');
  // A hidden left sidebar gives its width to the page.
  assert.equal(
    sideBand(1100, taskListMinimum, 304, 288, false, false),
    'medium',
  );
  assert.equal(sideBand(1100, taskListMinimum, 304, 288, true, false), 'wide');
  // A frame with a drawer is short: the panel docks only when a person opens it.
  assert.equal(sideBand(820, taskListMinimum, 304, 288, true, true), 'medium');
  assert.equal(sideBand(820, 704, 304, 288, true, true), 'sheet');
  assert.equal(sideBand(390, taskListMinimum, 304, 288, true, true), 'sheet');
});

await test('only the wide band reads and writes the stored choice', () => {
  const open = { width: 288, collapsed: false };
  const hidden = { width: 288, collapsed: true };
  assert.equal(sidePanelShown('wide', open, false), true);
  assert.equal(sidePanelShown('wide', hidden, true), false);
  for (const band of ['medium', 'sheet'] as const) {
    assert.equal(sidePanelShown(band, open, false), false);
    assert.equal(sidePanelShown(band, hidden, true), true);
  }
  assert.deepEqual(toggleSidePanel('wide', open, false), {
    store: hidden,
    openedHere: false,
  });
  assert.deepEqual(toggleSidePanel('wide', hidden, false), {
    store: open,
    openedHere: false,
  });
  for (const band of ['medium', 'sheet'] as const) {
    assert.deepEqual(toggleSidePanel(band, open, false), {
      store: null,
      openedHere: true,
    });
    assert.deepEqual(toggleSidePanel(band, open, true), {
      store: null,
      openedHere: false,
    });
  }
});
