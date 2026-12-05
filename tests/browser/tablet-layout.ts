import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';
const session = process.env.BROWSER_TEST_SESSION;
const note = process.env.TABLET_NOTE_PATH;
const output = process.env.TABLET_LAYOUT_OUTPUT;
assert.ok(session && note, 'Set BROWSER_TEST_SESSION and TABLET_NOTE_PATH.');

function browser(...args: string[]): string {
  return execFileSync(
    'agent-browser',
    ['--session', String(session), ...args],
    {
      encoding: 'utf8',
      timeout: 15_000,
    },
  ).trim();
}

function waitFor(condition: string): void {
  browser('wait', '--fn', condition, '--timeout', '10000');
}

const toolbar = '[role="toolbar"][aria-label="Formatting"]';
const row = `document.querySelector('${toolbar}')`;
const sidebar = '#notes-sidebar';
const sidebarOpen = `document.querySelector('${sidebar}').getBoundingClientRect().left === 0`;
const toolbarCheck = `(() => {
  const row = document.querySelector('${toolbar}');
  const column = row.parentElement;
  const frame = column.parentElement.getBoundingClientRect();
  const bounds = row.getBoundingClientRect();
  const buttons = [...row.querySelectorAll('button')];
  const first = buttons[0].getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(row).columnGap);
  const toolsWidth = buttons.reduce((sum, button) => sum + button.getBoundingClientRect().width, 0)
    + (buttons.length - 1) * gap;
  const maxWidth = frame.width - parseFloat(getComputedStyle(column).marginInlineEnd);
  const overflow = row.scrollWidth > row.clientWidth;
  return [
    [buttons.length > 0 && buttons.every(button =>
      Math.abs(button.getBoundingClientRect().top - first.top) < 1), 'tools wrap'],
    [bounds.left >= frame.left && bounds.right <= frame.right, 'toolbar leaves the note pane'],
    [Math.abs(bounds.width - Math.min(toolsWidth, maxWidth)) < 1, 'toolbar leaves usable width empty'],
    [overflow === (toolsWidth > maxWidth + 1), 'scrolling does not match the space available'],
    [document.documentElement.scrollWidth === innerWidth, 'page scrolls horizontally'],
  ].filter(([passes]) => !passes).map(([, problem]) => problem);
})()`;

const frameCheck = `(() => {
  const sidebar = document.querySelector('${sidebar}');
  const root = sidebar.parentElement;
  const bottom = root.querySelector('header').getBoundingClientRect().bottom;
  return [sidebar, ...root.querySelectorAll('[role="separator"][aria-controls="notes-sidebar"]')]
    .map(element => element.getBoundingClientRect().top - bottom);
})()`;

if (output) mkdirSync(output, { recursive: true });
browser('set', 'media', 'light', 'reduced-motion');
browser('open', new URL(note, origin).href);
browser('wait', toolbar, '--timeout', '10000');

for (const [width, height, drawer] of [
  [768, 1024, true],
  [820, 1180, true],
  [1024, 768, false],
  [1180, 820, false],
] as const) {
  const label = `${width}x${height}`;
  browser('set', 'viewport', String(width), String(height));
  assert.equal(
    browser(
      'eval',
      `innerWidth === ${width} && innerHeight === ${height} && matchMedia('(pointer: coarse)').matches`,
    ),
    'true',
    `${label} requires a coarse pointer. See the browser test setup.`,
  );
  const toggle = drawer ? 'Open navigation' : 'Hide the sidebar';
  browser('wait', `button[aria-label="${toggle}"]`, '--timeout', '10000');
  assert.deepEqual(JSON.parse(browser('eval', toolbarCheck)), [], label);
  waitFor(`(() => {
    const row = ${row};
    return row.parentElement.hasAttribute('data-scroll-end') === (row.scrollWidth - row.clientWidth > 1);
  })()`);
  if (output) browser('screenshot', join(output, `${label}.png`));

  if (drawer)
    browser('find', 'role', 'button', 'click', '--name', toggle, '--exact');
  waitFor(sidebarOpen);
  assert.deepEqual(
    JSON.parse(browser('eval', frameCheck)),
    drawer ? [0] : [0, 0],
    label,
  );
  if (drawer) {
    if (output) browser('screenshot', join(output, `${label}-drawer.png`));
    browser('press', 'Escape');
    browser(
      'wait',
      'button[aria-label="Open navigation"]',
      '--timeout',
      '10000',
    );
  }
  process.stdout.write(`PASS ${label}\n`);
}

browser('set', 'viewport', '1024', '768');
waitFor(`${row}.parentElement.hasAttribute('data-scroll-end')`);
browser('focus', `${toolbar} button[tabindex="0"]`);
browser('press', 'End');
assert.equal(
  browser('eval', `document.activeElement.getAttribute('aria-label')`),
  '"Table"',
);
assert.equal(
  browser(
    'eval',
    `document.activeElement.getBoundingClientRect().right <= ${row}.getBoundingClientRect().right`,
  ),
  'true',
  'End brings the last enabled tool fully into view',
);
browser('eval', `void (${row}.scrollLeft = ${row}.scrollWidth)`);
waitFor(
  `${row}.parentElement.hasAttribute('data-scroll-start') && !${row}.parentElement.hasAttribute('data-scroll-end')`,
);
browser('press', 'Home');
waitFor(`${row}.scrollLeft === 0`);
