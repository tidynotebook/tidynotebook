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
function button(name: string) {
  browser(
    'wait',
    '--fn',
    `(() => {
    const moving = document.getAnimations().some(animation =>
      animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity);
    if (moving) return false;
    const button = [...document.querySelectorAll('button')].find(element =>
      !element.disabled && element.getClientRects().length &&
      (element.getAttribute('aria-label') || element.textContent.trim()) === ${JSON.stringify(name)});
    if (!button) return false;
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  })()`,
  );
  browser('find', 'role', 'button', 'click', '--name', name, '--exact');
}
function newForm() {
  button('Add channel');
  button('Add ntfy');
  browser('wait', '#ntfy-topic');
  const topic = browser('get', 'value', '#ntfy-topic');
  assert.match(topic, /^tidy-[a-z2-7]{20}$/);
  return topic;
}
function checkFocus() {
  browser(
    'wait',
    '--fn',
    "!document.querySelector('#ntfy-topic') && document.activeElement?.textContent.trim() === 'Add channel'",
  );
}

browser('set', 'viewport', '1440', '900');
browser('open', origin + '/w/' + workspace + '?settings=notifications');
const first = newForm();
browser('press', 'Escape');
checkFocus();
const second = newForm();
assert.notEqual(first, second);
button('Cancel');
checkFocus();

const name = 'Topic check ' + randomUUID();
newForm();
browser('fill', '#service-channel-name', name);
browser('fill', '#ntfy-topic', 'saved-topic');
browser('press', 'Enter');
const settings = 'Settings for ntfy: ' + name;
button(settings);
button('Edit ntfy channel');
browser('wait', '#ntfy-topic');
assert.equal(browser('get', 'value', '#ntfy-topic'), 'saved-topic');
button('Cancel');
button(settings);
button('Remove channel');
