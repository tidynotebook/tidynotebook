import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const session = process.env.BROWSER_TEST_SESSION;
const workspace = process.env.TASK_WORKSPACE_ID;
assert.ok(
  session && workspace,
  'Set BROWSER_TEST_SESSION and TASK_WORKSPACE_ID.',
);
const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';
const run = randomUUID().slice(0, 6);
const titles: [string, string, string] = [
  'Plan the trip ' + run,
  'Water the plants ' + run,
  'Pay the rent ' + run,
];
const typed = [titles[0], titles[1] + ' every day', titles[2]];
const storageKey = 'notesapp.sideRegion';
const panel = '#frame-side';
const rowEditor = 'form[aria-label="Edit task"]';
const rowTitle = rowEditor + ' textarea';

function browser(...args: string[]) {
  return execFileSync(
    'agent-browser',
    ['--session', String(session), ...args],
    {
      timeout: 30_000,
      encoding: 'utf8',
    },
  ).trim();
}

function press(selector: string) {
  browser('scrollintoview', selector);
  browser('click', selector);
}

function edit(selector: string) {
  browser('scrollintoview', selector);
  browser('dblclick', selector);
}

function evaluate(script: string): unknown {
  return JSON.parse(browser('eval', script));
}

function waitFor(script: string) {
  browser('wait', '--fn', script);
}

function rowSelector(title: string) {
  return `[data-task-row]:has([aria-label=${JSON.stringify('Complete ' + title)}])`;
}

function frame(side: string) {
  return `document.querySelector('[data-frame-right]')?.dataset.frameRight === '${side}'`;
}

function stored() {
  return evaluate(`localStorage.getItem('${storageKey}')`);
}

function selectedId() {
  const id = evaluate(`location.pathname.split('/tasks/today/')[1] ?? null`);
  return typeof id === 'string' ? id : null;
}

function focusIn(selector: string) {
  return `Boolean(document.activeElement?.closest(${JSON.stringify(selector)}))`;
}

function sidePanelButton() {
  return evaluate(
    `document.querySelector('header [aria-controls="frame-side"]')?.getAttribute('aria-label') ?? null`,
  );
}

const today = new URL('/w/' + workspace + '/tasks/today', origin).href;
browser('set', 'viewport', '1280', '800');
browser('open', today);
browser('wait', '.ui-page-header button[aria-controls="task-line"]');
waitFor(frame('open') + ' || ' + frame('hidden'));
if (evaluate(frame('hidden')))
  browser('click', 'header [aria-controls="frame-side"]');
waitFor(frame('open'));

for (const [index, title] of titles.entries()) {
  browser('click', '.ui-page-header button[aria-controls="task-line"]');
  browser('wait', '#task-title');
  browser('fill', '#task-title', typed[index] ?? title);
  browser('press', 'Enter');
  browser('wait', rowSelector(title));
  waitFor(
    `document.querySelector(${JSON.stringify(rowSelector(title))})?.getAttribute('aria-current') === 'true'`,
  );
  browser('press', 'Escape');
}
assert.match(browser('get', 'text', panel), new RegExp(titles[2]));
assert.equal(
  evaluate(`document.querySelector('${panel} h2')?.textContent`),
  'Task details',
);
assert.equal(browser('get', 'attr', panel, 'aria-label'), 'Task details');

// The wide band keeps the choice in local storage.
const before = stored();
browser('click', 'header [aria-controls="frame-side"]');
waitFor(frame('hidden'));
assert.notEqual(stored(), before);
browser('click', 'header [aria-controls="frame-side"]');
waitFor(frame('open'));

// A click on a row selects it with no editor. A double click opens the
// editor in place and keeps the row selected.
press(rowSelector(titles[0]) + ' span.text-body');
waitFor(
  `document.querySelector(${JSON.stringify(rowSelector(titles[0]))})?.getAttribute('aria-current') === 'true'`,
);
assert.equal(browser('get', 'count', rowEditor), '0');
edit(rowSelector(titles[0]) + ' span.text-body');
browser('wait', rowTitle);
assert.equal(browser('get', 'value', rowTitle), titles[0]);
assert.equal(browser('get', 'count', panel + ' textarea'), '0');
assert.equal(
  browser('get', 'text', rowEditor + ' button[type="submit"]'),
  'Save',
);
const firstId = selectedId();
assert.ok(firstId);

// Escape order: the editor first, then the selection.
browser('press', 'Escape');
waitFor(`!document.querySelector('${rowEditor}')`);
waitFor(focusIn(rowSelector(titles[0])));
assert.equal(selectedId(), firstId);
browser('press', 'Escape');
waitFor(`!location.pathname.includes('/tasks/today/')`);
waitFor(
  `document.querySelector('${panel}').textContent.includes('No task is selected')`,
);
const emptyText = browser('get', 'text', panel);
assert.doesNotMatch(emptyText, /Enter/);

// A mark opens the panel field, and Escape in the panel returns to the row.
const repeatMark =
  rowSelector(titles[1]) + ' [aria-label$="Show in the side panel"]';
press(repeatMark);
waitFor(focusIn('#task-panel-repeat'));
assert.equal(browser('get', 'count', rowEditor), '0');
browser('press', 'Escape');
waitFor(focusIn(rowSelector(titles[1])));

// A band change keeps the editor and its draft.
edit(rowSelector(titles[0]) + ' span.text-body');
browser('wait', rowTitle);
const draft = titles[0] + ' draft';
browser('fill', rowTitle, draft);
const wideStored = stored();
browser('set', 'viewport', '1000', '800');
waitFor(frame('hidden'));
assert.equal(browser('get', 'value', rowTitle), draft);
assert.equal(sidePanelButton(), 'Show the side panel');
assert.equal(
  evaluate(`document.querySelector('[data-frame-left]').dataset.frameLeft`),
  'open',
);

// More details docks the panel, steps the left sidebar aside, and Escape
// returns to the editor field.
browser('find', 'role', 'button', 'click', '--name', 'More details');
waitFor(frame('open'));
waitFor(
  `document.querySelector('[data-frame-left]').dataset.frameLeft === 'hidden'`,
);
waitFor(focusIn(panel));
browser('press', 'Escape');
waitFor(focusIn(rowEditor));
assert.equal(browser('get', 'value', rowTitle), draft);

// Closing the panel restores the left sidebar. The medium band does not
// write the stored choice. A press outside the editor keeps an unsaved draft
// open, and Save writes it.
browser('click', 'header [aria-controls="frame-side"]');
waitFor(frame('hidden'));
waitFor(
  `document.querySelector('[data-frame-left]').dataset.frameLeft === 'open'`,
);
assert.equal(stored(), wideStored);
assert.equal(browser('get', 'value', rowTitle), draft);
assert.equal(
  evaluate(
    'document.querySelector(' +
      JSON.stringify(rowSelector(draft)) +
      ') === null',
  ),
  true,
);
browser('click', rowEditor + ' button[type="submit"]');
titles[0] = draft;
browser('wait', rowSelector(titles[0]));
browser('set', 'viewport', '1280', '800');
waitFor(frame('open'));

// A second edit right after a save starts from the saved task.
for (const suffix of [' again', ' and again']) {
  edit(rowSelector(titles[0]) + ' span.text-body');
  browser('wait', rowTitle);
  browser('wait', '300');
  browser('fill', rowTitle, draft + suffix);
  browser('press', 'Enter');
  titles[0] = draft + suffix;
  waitFor(`!document.querySelector('${rowEditor}')`);
  browser('wait', '1500');
  browser('wait', rowSelector(titles[0]));
}

// Cancel and Escape discard the draft.
for (const discard of [
  () => browser('find', 'role', 'button', 'click', '--name', 'Cancel'),
  () => browser('press', 'Escape'),
]) {
  edit(rowSelector(titles[0]) + ' span.text-body');
  browser('wait', rowTitle);
  browser('fill', rowTitle, 'Discarded');
  discard();
  waitFor(`!document.querySelector('${rowEditor}')`);
  browser('wait', rowSelector(titles[0]));
}

// A deep link selects and scrolls to the task with no editor, and the panel
// stays collapsed outside the wide band.
browser('set', 'viewport', '820', '1180');
browser('open', today + '/' + firstId);
browser('wait', rowSelector(titles[0]));
waitFor(
  `document.querySelector(${JSON.stringify(rowSelector(titles[0]))}).getAttribute('aria-current') === 'true'`,
);
assert.equal(browser('get', 'count', rowEditor), '0');
waitFor(frame('hidden'));

// A phone keeps the header button. With no selection the sheet shows the
// empty message, and closing it returns focus to the button.
browser('set', 'viewport', '390', '844');
browser('open', today);
browser('wait', rowSelector(titles[0]));
assert.equal(sidePanelButton(), 'Show the side panel');
browser('click', 'header [aria-controls="frame-side"]');
waitFor(frame('overlay'));
waitFor(
  `document.querySelector('${panel}').textContent.includes('No task is selected')`,
);
assert.equal(
  evaluate(`document.querySelector('main')?.closest('[inert]') !== null`),
  true,
);
browser('press', 'Escape');
waitFor(frame('hidden'));
waitFor(focusIn('header [aria-controls="frame-side"]'));

// On a phone one tap on the row, or on a mark in it, opens the sheet from its
// top. Edit in the sheet opens the editor. More details opens the sheet over
// the inert editor, and Escape returns to the button.
browser('set', 'viewport', '390', '844');
browser('open', today);
browser('wait', rowSelector(titles[0]));
const tap = `(() => {
  const text = document.querySelector(${JSON.stringify(rowSelector(titles[0]) + ' span.text-body')});
  text.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
  text.click();
  return true;
})()`;
evaluate(tap);
waitFor(
  `document.querySelector(${JSON.stringify(rowSelector(titles[0]))})?.getAttribute('aria-current') === 'true'`,
);
waitFor(frame('overlay'));
waitFor(
  `document.querySelector('${panel}').textContent.includes(${JSON.stringify(titles[0])})`,
);
assert.equal(browser('get', 'count', rowEditor), '0');
browser('press', 'Escape');
waitFor(frame('hidden'));
browser('click', repeatMark);
waitFor(frame('overlay'));
waitFor(
  `document.activeElement?.getAttribute('aria-label') === 'Close the side panel'`,
);
assert.equal(
  evaluate(`document.querySelector('${panel} .overflow-y-auto').scrollTop`),
  0,
);
browser('back');
waitFor(frame('hidden'));
evaluate(tap);
waitFor(frame('overlay'));
browser('find', 'role', 'button', 'click', '--name', 'Edit', '--exact');
browser('wait', rowEditor);
waitFor(frame('hidden'));
waitFor(focusIn(rowEditor));
browser('find', 'role', 'button', 'click', '--name', 'More details');
waitFor(frame('overlay'));
assert.equal(
  evaluate(
    `document.querySelector('${rowEditor}')?.closest('[inert]') !== null`,
  ),
  true,
);
waitFor(focusIn(panel));
browser('press', 'Escape');
waitFor(frame('hidden'));
waitFor(`document.activeElement?.textContent?.trim() === 'More details'`);
browser('press', 'Escape');
waitFor(`!document.querySelector('${rowEditor}')`);

// Deleting the selected task clears the selection and moves focus to the
// next row.
browser('set', 'viewport', '1280', '800');
browser('open', today);
browser('wait', rowSelector(titles[0]));
edit(rowSelector(titles[0]) + ' span.text-body');
browser('wait', rowTitle);
browser('press', 'Escape');
waitFor(`!document.querySelector('${rowEditor}')`);
for (const [index, title] of titles.entries()) {
  press(`[aria-label=${JSON.stringify('Actions for ' + title)}]`);
  browser('find', 'role', 'menuitem', 'click', '--name', 'Move to Trash');
  browser(
    'wait',
    '--fn',
    `!document.querySelector(${JSON.stringify(rowSelector(title))})`,
  );
  if (index === 0) {
    waitFor(`!location.pathname.includes('/tasks/today/')`);
    waitFor(
      `document.querySelector('${panel}').textContent.includes('No task is selected')`,
    );
    waitFor(focusIn(rowSelector(titles[1])));
  }
}
process.stdout.write('task side panel checks passed\n');
