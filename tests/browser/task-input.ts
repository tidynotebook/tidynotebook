import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const session = process.env.UI_AUDIT_SESSION;
const workspace = process.env.TASK_WORKSPACE_ID;
assert.ok(session && workspace, 'Set UI_AUDIT_SESSION and TASK_WORKSPACE_ID.');
const origin = process.env.UI_AUDIT_ORIGIN ?? 'http://localhost:3000';
const title = 'Meet Friday team ' + randomUUID().slice(0, 8);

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

browser('open', new URL('/w/' + workspace + '/tasks/inbox?add=1', origin).href);
browser('wait', '#task-title');
browser('fill', '#task-title', title + ' p1');
browser('wait', '[aria-label="Keep Friday in title"]');
browser('press', 'Tab');
browser(
  'wait',
  '--fn',
  'document.activeElement?.getAttribute("aria-label") === "Description"',
);
browser('press', 'Tab');
browser(
  'wait',
  '--fn',
  'document.activeElement?.getAttribute("aria-label") === "Keep Friday in title"',
);
browser('press', 'Enter');
browser(
  'wait',
  '--fn',
  '!document.querySelector(\'[aria-label="Keep Friday in title"]\') && !!document.querySelector(\'[aria-label="Keep p1 in title"]\')',
);
browser('click', 'form button[type=submit]');
const check = '[aria-label=' + JSON.stringify('Complete ' + title) + ']';
browser('wait', check);
browser(
  'wait',
  '--fn',
  "document.activeElement?.id === 'task-title' && document.activeElement.value === ''",
);
browser('press', 'Escape');
browser('find', 'role', 'button', 'click', '--name', title, '--exact');
browser(
  'wait',
  '--fn',
  'Array.from(document.querySelectorAll(\'button[aria-label="Priority"]\')).some(button => button.textContent?.includes("P1"))',
);

browser('wait', '--fn', "location.pathname.split('/').length === 6");
const address = browser('get', 'url');
browser('back');
browser('wait', '--fn', "location.pathname.endsWith('/tasks/inbox')");
browser('open', address);
browser('wait', '[aria-label="Task actions"]');
