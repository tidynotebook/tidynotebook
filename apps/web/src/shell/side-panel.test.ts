import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isSecondTap,
  sidePanelResize,
  sidePanelState,
  sideScreenOf,
} from './side-panel.ts';

const shown = { width: 300, collapsed: false };
const hidden = { width: 300, collapsed: true };
const base = {
  drawer: false,
  left: shown,
  right: shown,
  available: true,
  openedHere: false,
};

await test('a task list keeps its panel for each selected task', () => {
  assert.equal(
    sideScreenOf('tasks', 'today', '/w/a/tasks/today/one'),
    sideScreenOf('tasks', 'today', '/w/b/tasks/today/two'),
  );
  assert.notEqual(
    sideScreenOf('note', undefined, '/w/a/notes/one'),
    sideScreenOf('note', undefined, '/w/a/notes/two'),
  );
});

await test('the wide band follows the saved choice', () => {
  assert.equal(sidePanelState({ ...base, band: 'wide' }).visible, true);
  assert.equal(
    sidePanelState({ ...base, band: 'wide', right: hidden }).visible,
    false,
  );
  assert.equal(
    sidePanelState({ ...base, band: 'wide', available: false }).visible,
    false,
  );
});

await test('the sidebar steps aside only for an open panel in the medium band', () => {
  const open = { ...base, band: 'medium', openedHere: true } as const;
  assert.deepEqual(sidePanelState(open).left, hidden);
  assert.equal(sidePanelState({ ...open, openedHere: false }).left, shown);
  assert.equal(sidePanelState({ ...open, drawer: true }).leftStepsAside, false);
  assert.equal(sidePanelState({ ...open, left: hidden }).leftStepsAside, false);
});

await test('a sheet opens only for the screen that asked for it', () => {
  assert.equal(sidePanelState({ ...base, band: 'sheet' }).sheetOpen, false);
  assert.equal(
    sidePanelState({ ...base, band: 'sheet', openedHere: true }).sheetOpen,
    true,
  );
});

await test('a drag stores a collapse only in the wide band', () => {
  assert.deepEqual(sidePanelResize('wide', shown, hidden), {
    store: hidden,
    close: false,
  });
  assert.deepEqual(
    sidePanelResize('medium', shown, { width: 320, collapsed: true }),
    { store: { width: 320, collapsed: false }, close: true },
  );
});

await test('the second tap of a double tap is not a press on the sheet', () => {
  assert.equal(isSecondTap({ detail: 1, timeStamp: 1200 }, 1000), true);
  assert.equal(isSecondTap({ detail: 1, timeStamp: 1400 }, 1000), false);
  assert.equal(isSecondTap({ detail: 0, timeStamp: 1200 }, 1000), false);
});
