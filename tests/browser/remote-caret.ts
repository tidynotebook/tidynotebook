import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import {
  screenshotDirectory,
  hasChromium,
  isRecord,
  type Browser,
} from './browser.ts';
import {
  clearCollaborationFixtures,
  collaborationFixture,
} from './collaboration-fixture.ts';

const origin = process.env.UI_AUDIT_ORIGIN ?? 'http://localhost:3000';
const output = resolve(screenshotDirectory);
const marker = '- [ ] ';
const lines = [
  'Caret position',
  '',
  marker + 'Short task',
  marker + 'Check the report and send it to the team. '.repeat(4) + 'Done',
  '',
  '# Heading',
  '',
  'Check the position of the name tag near the edge of the screen. '
    .repeat(4)
    .trimEnd(),
];
const prefix = 'remote-caret';
const id = randomUUID().slice(0, 8);
const cleanup: (() => Promise<void>)[] = [];
const webkit = process.env.REMOTE_CARET_ENGINE === 'webkit';

type Session = {
  open(url: string): Promise<unknown>;
  fill(selector: string, value: string): Promise<void>;
  click(selector: string): Promise<void>;
  wait(selector: string): Promise<void>;
  evaluate<A>(run: (argument: A) => unknown, argument: A): Promise<unknown>;
  close(): Promise<void>;
  screenshot(path: string): Promise<void>;
};
type Theme = 'light' | 'dark';

function chromeSession(mobile: boolean, theme: Theme): Session {
  const name = `${prefix}-${id}-${mobile ? theme : 'desktop'}`;
  function run(...args: string[]): unknown {
    const command = spawnSync(
      'agent-browser',
      ['--session', name, '--json', ...args],
      {
        encoding: 'utf8',
        timeout: 15_000,
        env: { ...process.env, AGENT_BROWSER_DEFAULT_TIMEOUT: '10000' },
      },
    );
    assert.ok(
      command.stdout !== '',
      `agent-browser ${args[0]} returned no data.`,
    );
    const result: unknown = JSON.parse(command.stdout);
    assert.ok(isRecord(result));
    assert.equal(result.success, true, String(result.error));
    return result.data;
  }
  let closed = false;
  async function close() {
    if (closed) return;
    run('close');
    closed = true;
  }
  run('open', 'about:blank');
  cleanup.unshift(close);
  if (mobile) run('set', 'device', 'iPhone 14');
  else run('set', 'viewport', '1440', '900');
  run('set', 'media', theme, 'reduced-motion');
  return {
    close,
    async open(url) {
      run('open', url);
    },
    async fill(selector, value) {
      run('fill', selector, value);
    },
    async click(selector) {
      run('click', selector);
    },
    async wait(selector) {
      run('wait', selector);
    },
    async evaluate(fn, argument) {
      const data = run(
        'eval',
        `(${fn.toString()})(${JSON.stringify(argument)})`,
      );
      assert.ok(isRecord(data) && 'result' in data);
      return data.result;
    },
    async screenshot(path) {
      run('screenshot', path);
    },
  };
}

async function webKitSession(
  browser: Browser,
  mobile: boolean,
  theme: Theme,
): Promise<Session> {
  const context = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  return {
    open: (url) => page.goto(url),
    fill: (selector, value) => page.locator(selector).fill(value),
    click: (selector) => page.locator(selector).click(),
    wait: (selector) => page.locator(selector).waitFor(),
    evaluate: (run, argument) => page.evaluate(run, argument),
    async screenshot(path) {
      await page.screenshot({ path, animations: 'disabled' });
    },
    close: () => context.close(),
  };
}

function moveSelection({
  anchor,
  head,
}: {
  anchor: number;
  head: number;
}): void {
  const content = document.querySelector('.cm-content');
  if (content === null) throw new Error('Missing editor content.');
  // A task marker normally moves a local caret out of its source range.
  const tile: unknown = Reflect.get(content, 'cmTile');
  if (
    typeof tile !== 'object' ||
    tile === null ||
    !('root' in tile) ||
    typeof tile.root !== 'object' ||
    tile.root === null ||
    !('view' in tile.root)
  )
    throw new Error('Missing editor view.');
  const view = tile.root.view;
  if (
    typeof view !== 'object' ||
    view === null ||
    !('focus' in view) ||
    typeof view.focus !== 'function' ||
    !('dispatch' in view) ||
    typeof view.dispatch !== 'function'
  )
    throw new Error('Missing editor controls.');
  view.focus();
  view.dispatch({ selection: { anchor, head }, filter: false });
}

function measure({
  row,
  edge,
}: {
  row: number;
  edge: 'start' | 'end' | 'box' | number;
}) {
  const line = document.querySelectorAll('.cm-line')[row];
  const scroller = document.querySelector('.cm-scroller');
  if (!(line instanceof HTMLElement) || !(scroller instanceof HTMLElement))
    throw new Error('Missing line or scroller.');
  const scroll = scroller.getBoundingClientRect();
  const right = scroll.left + scroller.clientLeft + scroller.clientWidth;
  const text = line.querySelector('.cm-np-list-body') ?? line;
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.parentElement?.closest(
        '.cm-ySelectionCaret, [contenteditable=false]',
      )
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
  const range = document.createRange();
  const chars: DOMRect[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    for (let i = 0; i < (node.textContent?.length ?? 0); i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      chars.push(range.getBoundingClientRect());
    }
  }
  const nearRight = chars.findIndex(
    (char) => char.width > 0 && char.right > right - 38,
  );
  const first = chars[0];
  const box = line.querySelector('.cm-np-task-box');
  const lineRect = line.getBoundingClientRect();
  const expected =
    typeof edge === 'number'
      ? chars[edge]
      : edge === 'box'
        ? box?.getBoundingClientRect()
        : edge === 'start'
          ? first
          : chars.at(-1);
  const caret = line
    .querySelector('.cm-ySelectionCaret')
    ?.getBoundingClientRect();
  const label = line
    .querySelector<HTMLElement>('.cm-ySelectionInfo[data-active="true"]')
    ?.getBoundingClientRect();
  const expectedX =
    expected === undefined
      ? lineRect.left
      : edge === 'start'
        ? expected.left
        : expected.right +
          (edge === 'box' && box !== null
            ? parseFloat(getComputedStyle(box).marginRight)
            : 0);
  const target = expected ?? lineRect;
  return {
    nearRight,
    wraps:
      expected !== undefined &&
      first !== undefined &&
      expected.top > first.top + 10,
    dx:
      caret === undefined
        ? null
        : Math.abs((caret.left + caret.right) / 2 - expectedX),
    dy:
      caret === undefined
        ? null
        : Math.abs(
            (caret.top + caret.bottom) / 2 - (target.top + target.bottom) / 2,
          ),
    rightOverflow: label === undefined ? null : label.right - right,
    leftOverflow: label === undefined ? null : scroll.left - label.left,
    wouldClip:
      caret !== undefined &&
      label !== undefined &&
      caret.left + label.width > right + 5,
    selected: line.querySelector('.cm-ySelection')?.textContent ?? '',
  };
}

async function check(
  sender: Session,
  receiver: Session,
  name: string,
  row: number,
  offset: number,
  edge: 'start' | 'end' | 'box' | number,
  options: {
    from?: number;
    wrap?: boolean;
    tag?: boolean;
    capture?: Theme;
  } = {},
) {
  const start = lines
    .slice(0, row)
    .reduce((sum, line) => sum + line.length + 1, 0);
  await sender.evaluate(moveSelection, {
    anchor: start + (options.from ?? offset),
    head: start + offset,
  });
  const deadline = Date.now() + 4500;
  let result: unknown;
  do {
    result = await receiver.evaluate(measure, { row, edge });
    if (
      isRecord(result) &&
      typeof result.dx === 'number' &&
      result.dx < 2 &&
      typeof result.dy === 'number' &&
      result.dy < 5 &&
      (!options.wrap || result.wraps) &&
      (options.from === undefined ||
        result.selected === lines[row]?.slice(options.from, offset)) &&
      (!options.tag ||
        (result.wouldClip &&
          typeof result.rightOverflow === 'number' &&
          result.rightOverflow <= 1 &&
          typeof result.leftOverflow === 'number' &&
          result.leftOverflow <= 1)) &&
      (options.capture === undefined ||
        typeof result.rightOverflow === 'number')
    ) {
      if (options.capture !== undefined) {
        const path = `${output}/${prefix}-${name}-${options.capture}${webkit ? '-webkit' : ''}.png`;
        await receiver.screenshot(path);
        assert.ok(statSync(path).size > 0);
      }
      process.stdout.write(`${name} passed\n`);
      return;
    }
    await setTimeout(40);
  } while (Date.now() < deadline);
  assert.fail(`${name}: ${JSON.stringify(result)}`);
}

mkdirSync(output, { recursive: true });
try {
  let browser: Browser | null = null;
  if (webkit) {
    const loaded: unknown = await import(
      pathToFileURL(
        process.env.PLAYWRIGHT_MODULE ??
          '.local-app/node_modules/playwright-core/index.mjs',
      ).href
    );
    const driver = { chromium: isRecord(loaded) ? loaded.webkit : undefined };
    assert.ok(hasChromium(driver), 'Playwright must provide WebKit.');
    const executablePath = process.env.WEBKIT_EXECUTABLE;
    browser = await driver.chromium.launch(
      executablePath === undefined ? undefined : { executablePath },
    );
    const started = browser;
    cleanup.push(() => started.close());
  }
  const session = (mobile: boolean, theme: Theme) =>
    browser === null
      ? chromeSession(mobile, theme)
      : webKitSession(browser, mobile, theme);
  const fixture = await collaborationFixture(
    origin,
    cleanup,
    ` ${id}`,
    undefined,
    lines.join('\n'),
  );
  const note = `${origin}/w/${fixture.workspaceId}/notes/${fixture.fileId}`;
  async function openNote(session: Session, email: string) {
    await session.open(`${origin}/login`);
    await session.wait('input[type=email]');
    await session.fill('input[type=email]', email);
    await session.fill('input[type=password]', fixture.password);
    await session.click('button[type=submit]');
    await session.wait('[aria-label^="Account"]');
    await session.open(note);
    await session.wait('[data-live-connection=Live]');
    await session.wait('.cm-content');
  }

  const sender = await session(false, 'light');
  await openNote(sender, fixture.editor);

  for (const theme of ['light', 'dark'] as const) {
    const receiver = await session(true, theme);
    await openNote(receiver, fixture.owner);
    await receiver.wait(`html[data-theme="${theme}"]`);
    await receiver.evaluate(() => document.fonts.ready.then(() => true), null);
    const device = await receiver.evaluate(
      () => ({
        width: innerWidth,
        height: innerHeight,
        touch:
          'ontouchstart' in window && matchMedia('(pointer: coarse)').matches,
      }),
      null,
    );
    assert.ok(isRecord(device));
    assert.equal(device.width, 390);
    assert.equal(device.height, 844);
    assert.equal(device.touch, true);
    const shortEnd = lines[2]?.length ?? 0;
    const wrappedEnd = lines[3]?.length ?? 0;
    await check(sender, receiver, 'short-task', 2, shortEnd, 'end', {
      capture: theme,
    });
    await check(sender, receiver, 'wrapped-task', 3, wrappedEnd, 'end', {
      wrap: true,
      capture: theme,
    });
    await check(sender, receiver, 'task-start', 2, marker.length, 'start');
    await check(sender, receiver, 'heading-text', 5, 3, 0);
    await check(sender, receiver, 'blank-line', 4, 0, 'start');
    await check(sender, receiver, 'forward-selection', 2, shortEnd, 'end', {
      from: marker.length,
    });
    await check(sender, receiver, 'hidden-heading-mark', 5, 1, 'start');
    await check(sender, receiver, 'hidden-task-mark', 2, 4, 'box');
    const plain = await receiver.evaluate(measure, {
      row: 7,
      edge: 'end',
    });
    assert.ok(isRecord(plain));
    const { nearRight } = plain;
    assert.ok(
      typeof nearRight === 'number' && nearRight >= 0,
      'The note needs text near the right edge.',
    );
    await check(
      sender,
      receiver,
      'right-edge-tag',
      7,
      nearRight + 1,
      nearRight,
      {
        tag: true,
        capture: theme,
      },
    );
    await receiver.close();
  }
} finally {
  await clearCollaborationFixtures(cleanup);
}
