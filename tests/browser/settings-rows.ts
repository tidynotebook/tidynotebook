import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const session = process.env.BROWSER_TEST_SESSION;
const workspace = process.env.SETTINGS_WORKSPACE_ID;
assert.ok(
  session && workspace,
  'Set BROWSER_TEST_SESSION and SETTINGS_WORKSPACE_ID.',
);
const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';

function browser(...args: string[]): string {
  return execFileSync(
    'agent-browser',
    ['--session', String(session), ...args],
    {
      timeout: 15_000,
      encoding: 'utf8',
    },
  ).trim();
}

browser('set', 'viewport', '1440', '900');
browser('open', `${origin}/w/${workspace}?settings=account`);
browser('wait', 'button[aria-label="Edit name"]', '--timeout', '10000');

const differences = browser(
  'eval',
  `(() => {
  const edit = document.querySelector('button[aria-label="Edit name"]');
  const name = edit.closest('[data-ui-row]');
  const dividerRight = name.getBoundingClientRect().right -
    parseFloat(getComputedStyle(name, '::after').right);
  const email = name.nextElementSibling.querySelector('[data-setting-control] > span');
  const meter = document.querySelector('[role="meter"][aria-label="Storage"]');
  const storage = meter?.closest('[data-ui-row]')?.querySelector('[data-setting-control] > span');
  const remove = [...document.querySelectorAll('button')].find(
    (button) => button.textContent.trim() === 'Delete account',
  );
  return Object.entries({edit, email, storage, meter, remove})
    .filter(([, element]) => !element || Math.abs(element.getBoundingClientRect().right - dividerRight) > 1)
    .map(([label]) => label);
})()`,
);
assert.equal(
  differences,
  '[]',
  `Controls outside the shared edge: ${differences}`,
);
