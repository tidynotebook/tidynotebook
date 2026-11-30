import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const session = process.env.UI_AUDIT_SESSION;
const workspace = process.env.TASK_WORKSPACE_ID;
assert.ok(session && workspace, 'Set UI_AUDIT_SESSION and TASK_WORKSPACE_ID.');
const origin = process.env.UI_AUDIT_ORIGIN ?? 'http://localhost:3000';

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
    "Array.from(document.querySelectorAll('button')).some(b => b.getClientRects().length && !b.disabled && (b.getAttribute('aria-label') || b.textContent.trim()) === " +
      JSON.stringify(name) +
      ')',
  );
  browser('find', 'role', 'button', 'click', '--name', name, '--exact');
}
function newForm() {
  const opener =
    "Array.from(document.querySelectorAll('button')).find(b => b.getClientRects().length && b.textContent.trim() === 'Add channel')";
  browser('wait', '--fn', 'Boolean(' + opener + ')');
  browser('eval', opener + '.focus()');
  browser('press', 'Enter');
  button('Set up ntfy');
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
browser('fill', '#ntfy-name', name);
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
