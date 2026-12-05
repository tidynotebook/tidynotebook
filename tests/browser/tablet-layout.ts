import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';
const state = process.env.BROWSER_TEST_STATE;
const note = process.env.TABLET_NOTE_PATH;
const output = process.env.TABLET_LAYOUT_OUTPUT;
assert.ok(state && note, 'Set BROWSER_TEST_STATE and TABLET_NOTE_PATH.');

function browser(session: string, ...args: string[]): string {
  return execFileSync('agent-browser', ['--session', session, ...args], {
    encoding: 'utf8',
    timeout: 15_000,
  }).trim();
}

const toolbar = '[role="toolbar"][aria-label="Formatting"]';
const row = `document.querySelector('${toolbar}')`;
const tableButton = 'button[aria-label="Table"]';
const sidebar = '#notes-sidebar';
const sidebarOpen = `document.querySelector('${sidebar}').getBoundingClientRect().left === 0`;
const sideRegion = '#frame-side';
const toolbarCheck = `(() => {
  const row = document.querySelector('${toolbar}');
  const column = row.parentElement;
  const frame = column.parentElement.getBoundingClientRect();
  const bounds = row.getBoundingClientRect();
  const buttons = [...row.querySelectorAll('button')];
  const first = buttons[0].getBoundingClientRect();
  const style = getComputedStyle(row);
  const gap = parseFloat(style.columnGap);
  const toolsWidth = buttons.reduce((sum, button) => sum + button.getBoundingClientRect().width, 0)
    + (buttons.length - 1) * gap + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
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

const frameCheck = (phone: boolean): string => `(() => {
  const sidebar = document.querySelector('${sidebar}');
  const root = sidebar.parentElement;
  const top = ${phone} ? 0 : root.querySelector('header').getBoundingClientRect().bottom;
  const side = document.querySelector('${sideRegion}');
  const panels = side.hidden ? [sidebar] : [sidebar, side];
  const handles = [...root.querySelectorAll('[role="separator"]')]
    .filter(handle => panels.some(panel => panel.id === handle.getAttribute('aria-controls')));
  return [...panels, ...handles].map(element => element.getBoundingClientRect().top - top);
})()`;
const currentToolVisible = `(() => {
  const row = ${row};
  const active = document.activeElement;
  const bounds = row.getBoundingClientRect();
  const tool = active.getBoundingClientRect();
  return active === row.querySelector('button[tabindex="0"]')
    && active.getAttribute('aria-label') === 'Table'
    && tool.left >= bounds.left && tool.right <= bounds.right;
})()`;

function testLayout(
  run: (...args: string[]) => string,
  label: string,
  width: number,
  height: number,
  mode: 'phone' | 'drawer' | 'docked' | 'both-panels',
  coarse: boolean,
): void {
  const docked = mode === 'docked' || mode === 'both-panels';
  const toggle = docked ? 'Hide the sidebar' : 'Open navigation';
  const expectedEdges =
    mode === 'both-panels' ? [0, 0, 0, 0] : docked ? [0, 0] : [0];

  run('wait', `button[aria-label="${toggle}"]`, '--timeout', '10000');
  assert.equal(
    run(
      'eval',
      `innerWidth === ${width} && innerHeight === ${height} && matchMedia('(pointer: coarse)').matches === ${coarse}`,
    ),
    'true',
    `${label} has an incorrect viewport or pointer mode`,
  );
  assert.deepEqual(JSON.parse(run('eval', toolbarCheck)), [], label);
  run(
    'wait',
    '--fn',
    `(() => {
    const row = ${row};
    return row.parentElement.hasAttribute('data-scroll-end') === (row.scrollWidth - row.clientWidth > 1);
  })()`,
    '--timeout',
    '10000',
  );
  if (output) run('screenshot', join(output, `${label}.png`));

  if (!docked)
    run('find', 'role', 'button', 'click', '--name', toggle, '--exact');
  run('wait', '--fn', sidebarOpen, '--timeout', '10000');
  assert.deepEqual(
    JSON.parse(run('eval', frameCheck(mode === 'phone'))),
    expectedEdges,
    label,
  );
  if (!docked) {
    if (output) run('screenshot', join(output, `${label}-drawer.png`));
    run('press', 'Escape');
    run('wait', 'button[aria-label="Open navigation"]', '--timeout', '10000');
  }
  process.stdout.write(`PASS ${label}\n`);
}

if (output) mkdirSync(output, { recursive: true });
const touch = `tablet-layout-touch-${process.pid}`;
const mouse = `tablet-layout-mouse-${process.pid}`;
const noteUrl = new URL(note, origin).href;
try {
  const run = browser.bind(null, touch);
  run(
    '--args',
    '--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1',
    '--state',
    state,
    'open',
    noteUrl,
  );
  run('set', 'media', 'light', 'reduced-motion');
  run('wait', toolbar, '--timeout', '10000');
  for (const [width, portrait, landscape, mode] of [
    [768, 1024, 576, 'drawer'],
    [820, 1180, 615, 'drawer'],
    [1024, 1366, 768, 'docked'],
    [1180, 1573, 820, 'docked'],
  ] as const) {
    for (const height of [portrait, landscape]) {
      run('set', 'viewport', String(width), String(height));
      testLayout(run, `${width}x${height}`, width, height, mode, true);
    }
  }

  run('set', 'viewport', '1180', '820');
  run('focus', `${toolbar} ${tableButton}`);
  assert.equal(
    run('eval', currentToolVisible),
    'true',
    'Table is fully visible before resize',
  );
  assert.equal(Number(run('eval', `${row}.scrollLeft`)), 0);
  run('set', 'viewport', '390', '844');
  run('wait', '--fn', currentToolVisible, '--timeout', '3000');
  assert.ok(
    Number(run('eval', `${row}.scrollLeft`)) > 0,
    'Resize reveals the same focused tool',
  );
  process.stdout.write('PASS focus stays visible after resize\n');

  run('press', 'Home');
  run('wait', '--fn', `${row}.scrollLeft === 0`, '--timeout', '10000');
  assert.equal(
    run(
      'eval',
      `(() => {
      const row = ${row};
      const table = row.querySelector('${tableButton}').getBoundingClientRect();
      return row.scrollWidth > row.clientWidth && table.left >= row.getBoundingClientRect().right;
    })()`,
    ),
    'true',
    'Table starts outside the visible toolbar',
  );
  run('press', 'End');
  assert.equal(
    run('eval', currentToolVisible),
    'true',
    'End focuses Table and brings it fully into view',
  );
  run('eval', `void (${row}.scrollLeft = ${row}.scrollWidth)`);
  run(
    'wait',
    '--fn',
    `${row}.parentElement.hasAttribute('data-scroll-start') && !${row}.parentElement.hasAttribute('data-scroll-end')`,
    '--timeout',
    '10000',
  );
  run('press', 'Home');
  run('wait', '--fn', `${row}.scrollLeft === 0`, '--timeout', '10000');
  process.stdout.write('PASS End reveals the hidden Table button\n');
  testLayout(run, '390x844-phone', 390, 844, 'phone', true);

  run('set', 'media', 'dark', 'reduced-motion');
  run(
    'wait',
    '--fn',
    "document.documentElement.dataset.theme === 'dark'",
    '--timeout',
    '10000',
  );
  run('set', 'viewport', '820', '1180');
  testLayout(run, '820x1180-dark', 820, 1180, 'drawer', true);
} finally {
  browser(touch, 'close');
}

try {
  const run = browser.bind(null, mouse);
  run('--state', state, 'open', noteUrl);
  run('set', 'media', 'light', 'reduced-motion');
  run('set', 'viewport', '1440', '900');
  run('wait', toolbar, '--timeout', '10000');
  run('wait', 'button[aria-controls="frame-side"]', '--timeout', '10000');
  if (run('eval', `document.querySelector('${sideRegion}').hidden`) === 'true')
    run(
      'find',
      'role',
      'button',
      'click',
      '--name',
      'Show the side region',
      '--exact',
    );
  run('wait', `${sideRegion}:not([hidden])`, '--timeout', '10000');
  testLayout(run, '1440x900-desktop', 1440, 900, 'both-panels', false);

  run('tab', 'new', 'chrome://settings/appearance');
  run('wait', '--load', 'load', '--timeout', '10000');
  const zoom = run('snapshot', '-i').match(
    /combobox "Page zoom"[^\n]*ref=(e\d+)/,
  )?.[1];
  assert.ok(zoom, 'Chrome has a Page zoom control');
  run('select', '@' + zoom, '2');
  run('tab', 'close');
  run(
    'wait',
    '--fn',
    'innerWidth === 720 && devicePixelRatio === 2',
    '--timeout',
    '10000',
  );
  testLayout(run, '1440x900-zoom-200', 720, 450, 'phone', false);
} finally {
  browser(mouse, 'close');
}
