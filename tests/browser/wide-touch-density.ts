import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const state = process.env.UI_AUDIT_STATE;
const workspace = process.env.UI_AUDIT_WORKSPACE;
assert.ok(state && workspace, 'Set UI_AUDIT_STATE and UI_AUDIT_WORKSPACE.');
const origin = process.env.UI_AUDIT_ORIGIN ?? 'http://localhost:3000';

const profiles = [
  {
    name: 'Tablet',
    width: 1232,
    height: 770,
    touch: true,
    expected: [44, 42, 40],
  },
  {
    name: 'Phone',
    width: 390,
    height: 844,
    touch: true,
    expected: [48, 46, 44],
  },
  {
    name: 'Desktop',
    width: 1280,
    height: 800,
    touch: false,
    expected: [32, 30, 28],
  },
];

for (const { name, width, height, touch, expected } of profiles) {
  const phone = name === 'Phone';
  const session = `density-${randomUUID()}`;
  const browser = (...args: string[]): string =>
    execFileSync('agent-browser', ['--session', session, ...args], {
      encoding: 'utf8',
      timeout: 15_000,
    }).trim();

  // Headless Chromium has no primary pointer without emulation.
  const pointer = touch
    ? 'primaryPointerType=2,availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1,maxTouchPoints=5'
    : 'primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2';
  const flags = `--blink-settings=${pointer}${touch ? '\n--touch-events=enabled' : ''}`;
  try {
    if (phone) {
      browser('--state', state, 'set', 'device', 'iPhone 14');
    } else {
      browser(
        '--args',
        flags,
        '--state',
        state,
        'set',
        'viewport',
        String(width),
        String(height),
      );
    }
    browser('open', `${origin}/w/${workspace}`);
    assert.deepEqual(
      JSON.parse(
        browser(
          'eval',
          `[
        innerWidth, innerHeight,
        matchMedia('(pointer: ${touch ? 'coarse' : 'fine'})').matches,
        matchMedia('(hover: ${touch ? 'none' : 'hover'})').matches,
        navigator.maxTouchPoints
      ]`,
        ),
      ),
      [width, height, true, true, touch ? 5 : 0],
      name,
    );

    browser('wait', '.ui-list-row');
    const list = browser('eval', pitchOf('.ui-content-list', '.ui-list-row'));
    const account = browser(
      'eval',
      'document.querySelector(\'button[aria-label^="Account:"]\').getBoundingClientRect().height',
    );
    if (phone) browser('tap', 'button[aria-label="Open navigation"]');
    browser('wait', '[role="treeitem"]');
    const tree = browser('eval', pitchOf('[role="tree"]', '[role="treeitem"]'));
    assert.deepEqual(
      [Number(list), Number(tree), Number(account)],
      expected,
      name,
    );
    process.stdout.write(
      `${name}: list ${list} px, tree ${tree} px, header ${account} px\n`,
    );
  } finally {
    browser('close');
  }
}

/** Measures two adjacent rows of one group, so a group heading never adds to the pitch. */
function pitchOf(group: string, row: string): string {
  return `(() => {
    for (const parent of document.querySelectorAll(${JSON.stringify(group)})) {
      const [first, next] = parent.querySelectorAll(${JSON.stringify(row)});
      if (next !== undefined)
        return next.getBoundingClientRect().top - first.getBoundingClientRect().top;
    }
    return Number.NaN;
  })()`;
}
