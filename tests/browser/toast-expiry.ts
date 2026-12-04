import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const { BROWSER_TEST_SESSION: session, TOAST_NOTE_PATH: notePath } =
  process.env;
assert.ok(session && notePath, 'Set BROWSER_TEST_SESSION and TOAST_NOTE_PATH.');
const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';
const editor = 'main .cm-content';
const close = '[data-toast-layer] button[aria-label="Close this notice"]';
const search = 'input[aria-controls="command-palette-list"]';
const copy = 'Copy this note as Markdown';

const browser = (...args: string[]) =>
  execFileSync('agent-browser', ['--session', session, ...args], {
    timeout: 15_000,
    encoding: 'utf8',
  }).trim();

browser('open', new URL(notePath, origin).href);
browser('wait', '--timeout', '8000', editor);
browser('find', 'role', 'button', 'click', '--name', 'Search', '--exact');
browser('wait', '--timeout', '5000', search);
browser('fill', search, copy);
browser('find', 'role', 'option', 'click', '--name', copy, '--exact');
browser('wait', '--timeout', '5000', close);
browser('focus', editor);
browser('focus', close);
const activeIs = (selector: string) =>
  `document.activeElement === document.querySelector(${JSON.stringify(selector)})`;
assert.equal(browser('eval', activeIs(close)), 'true');
browser(
  'wait',
  '--timeout',
  '8000',
  '--fn',
  `!document.querySelector(${JSON.stringify(close)})`,
);
browser('wait', '--timeout', '2000', '--fn', activeIs(editor));
process.stdout.write(
  'The copy notice expired and focus returned to the editor.\n',
);
