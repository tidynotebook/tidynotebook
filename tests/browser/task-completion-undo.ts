import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const { BROWSER_TEST_SESSION: session, TASK_WORKSPACE_ID: workspace } =
  process.env;
assert.ok(
  session && workspace,
  'Set BROWSER_TEST_SESSION and TASK_WORKSPACE_ID.',
);
const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';
const inbox = new URL(`/w/${workspace}/tasks/inbox`, origin).href;
const suffix = randomUUID().slice(0, 8);
const first = `Review the draft with the design team and confirm all drawing changes for the next project meeting ${suffix}`;
const second = `Send the draft ${suffix}`;
const third = `Confirm the revised delivery dates with the supplier before updating the installation schedule ${suffix}`;
const completedMessage = `Completed "${first}".`;
const add = '.ui-page-header button[aria-controls="task-line"]';
const submit = '#task-line button[type="submit"]';
const named = (name: string) => `button[aria-label=${JSON.stringify(name)}]`;
const taskCheck = (name: string) => `[data-task-row] ${named(name)}`;

function browser(...args: string[]) {
  return execFileSync(
    'agent-browser',
    ['--session', String(session), ...args],
    {
      timeout: 15_000,
      encoding: 'utf8',
    },
  ).trim();
}

function waitFor(script: string) {
  browser('wait', '--timeout', '8000', '--fn', `Boolean(${script})`);
}

const find = (selector: string) =>
  `document.querySelector(${JSON.stringify(selector)})`;
const openFirst = find(taskCheck(`Complete ${first}`));
const checkedFirst = find(taskCheck(`Reopen ${first}`));
const undoFirst = named(`Undo completion of ${first}`);
const closeNotice = `[data-toast-layer] ${named('Close this notice')}`;
const toastMessage = '[data-toast-message]';

browser('set', 'viewport', '1440', '900');
browser('set', 'media', 'light');
browser('open', inbox);
browser('wait', add);
browser('click', add);
for (const title of [first, second, third]) {
  browser('wait', '#task-title');
  browser('fill', '#task-title', title);
  waitFor(`${find(submit)}?.disabled === false`);
  browser('click', submit);
  waitFor(`${find('#task-title')}?.value === ''`);
  browser('wait', taskCheck(`Complete ${title}`));
}
browser('find', 'role', 'button', 'click', '--name', 'Cancel');

const followingRow = `${find(taskCheck(`Complete ${second}`))}.closest('[data-task-row]')`;
const initialTop = browser(
  'eval',
  `${followingRow}.getBoundingClientRect().top`,
);
browser(
  'eval',
  `${openFirst}.closest('[data-task-row]').querySelector('[data-task-list-row]').focus()`,
);
browser('press', 'Space');
waitFor(
  `${checkedFirst}?.closest('[data-task-motion]')?.dataset.taskMotion === 'checked'`,
);
assert.equal(
  browser('eval', `${followingRow}.getBoundingClientRect().top`),
  initialTop,
);
waitFor(`!${checkedFirst}`);
assert.ok(
  Number(browser('eval', `${followingRow}.getBoundingClientRect().top`)) <
    Number(initialTop),
);
assert.equal(browser('get', 'text', '[data-toast-message]'), completedMessage);
assert.equal(
  browser(
    'eval',
    `Array.from(document.querySelectorAll('[role="status"]')).some(node => node.textContent.includes(${JSON.stringify(completedMessage)}))`,
  ),
  'true',
);
browser('focus', undoFirst);
browser('press', 'Enter');
waitFor(
  `${openFirst} && !${find(undoFirst)} && !${openFirst}.closest('[data-task-motion="restoring"]')`,
);
assert.equal(
  browser('eval', `${followingRow}.getBoundingClientRect().top`),
  initialTop,
);

browser('set', 'offline', 'on');
try {
  assert.equal(browser('eval', 'navigator.onLine'), 'false');
  browser('eval', `${openFirst}.click()`);
  waitFor(`!!${checkedFirst}`);
  browser('eval', `${checkedFirst}.click()`);
  waitFor(`!!${openFirst}`);
  assert.equal(
    browser('eval', `${followingRow}.getBoundingClientRect().top`),
    initialTop,
  );
} finally {
  browser('set', 'offline', 'off');
}

browser('set', 'device', 'iPhone 12');
browser('set', 'media', 'dark', 'reduced-motion');
browser('reload');
waitFor(`!!${openFirst}`);
browser('click', `${taskCheck(`Complete ${first}`)} + [data-task-list-row]`);
waitFor(
  `Array.from(document.querySelectorAll('[aria-modal="true"] button')).some(button => button.textContent === 'Complete')`,
);
browser('find', 'role', 'button', 'click', '--name', 'Complete', '--exact');
waitFor(
  `${checkedFirst}?.closest('[data-task-motion]')?.dataset.taskMotion === 'checked'`,
);
assert.equal(
  browser(
    'eval',
    `getComputedStyle(${checkedFirst}.closest('[data-task-motion]')).transitionDuration`,
  ),
  '"0s"',
);
waitFor(`${find(undoFirst)} && ${find('[data-phone-sheet-footer]')}`);
assert.equal(
  browser(
    'eval',
    `(() => {
  const message = ${find('[data-toast-message]')};
  const undo = ${find(undoFirst)};
  const footer = ${find('[data-phone-sheet-footer]')};
  return getComputedStyle(message).textOverflow === 'ellipsis' &&
    message.scrollWidth > message.clientWidth &&
    undo.getBoundingClientRect().bottom < footer.getBoundingClientRect().top;
})()`,
  ),
  'true',
);
waitFor(`!${checkedFirst}`);
browser('wait', undoFirst);
assert.equal(
  browser(
    'eval',
    `(() => {
  const bounds = ${find('[data-toast-message]')}.closest('[data-toast-layer]').getBoundingClientRect();
  return [${find(add)}, ${find('button[aria-label="Open navigation"]')}].every(
    control => control && control.getBoundingClientRect().bottom <= bounds.top,
  );
})()`,
  ),
  'true',
);
browser('click', undoFirst);
waitFor(`!!${openFirst}`);

const openSecond = find(taskCheck(`Complete ${second}`));
const checkedSecond = find(taskCheck(`Reopen ${second}`));
const undoSecond = named(`Undo completion of ${second}`);
browser('click', taskCheck(`Complete ${second}`));
waitFor(`${find(undoSecond)} && ${find(closeNotice)}`);
waitFor(`!${checkedSecond}`);
browser('focus', add);
browser('focus', undoSecond);
browser('press', 'Tab');
assert.equal(
  browser(
    'eval',
    `(() => {
  const close = ${find(closeNotice)};
  return close === document.activeElement && close.matches(':focus-visible') &&
    parseFloat(getComputedStyle(close).outlineWidth) > 0 &&
    close.offsetWidth >= 44 && close.offsetHeight >= 44;
})()`,
  ),
  'true',
);
browser('press', 'Enter');
waitFor(`!${find(toastMessage)} && document.activeElement === ${find(add)}`);
assert.equal(browser('eval', `Boolean(${openSecond})`), 'false');

const openThird = taskCheck(`Complete ${third}`);
const undoThird = named(`Undo completion of ${third}`);
const failureMessage = `Could not undo completion of ${third}. Try again.`;
browser('click', openThird);
waitFor(`!!${find(undoThird)}`);
browser(
  'eval',
  `(() => {
    const add = IDBObjectStore.prototype.add;
    window.restoreQueueWrite = () => { IDBObjectStore.prototype.add = add; };
    IDBObjectStore.prototype.add = function (row, ...rest) {
      if (this.name === 'taskQueue' && row.command?.operation === 'reopenTask') {
        throw new DOMException('Test write failure.', 'QuotaExceededError');
      }
      return add.call(this, row, ...rest);
    };
  })()`,
);
try {
  browser('click', undoThird);
  waitFor(
    `${find(toastMessage)}?.textContent === ${JSON.stringify(failureMessage)}`,
  );
} finally {
  browser('eval', 'window.restoreQueueWrite()');
}
browser('click', closeNotice);
waitFor(`!${find(toastMessage)}`);
assert.equal(browser('eval', `Boolean(${find(openThird)})`), 'false');
assert.equal(
  browser(
    'eval',
    `document.body.textContent.includes(${JSON.stringify(failureMessage)})`,
  ),
  'false',
);
assert.equal(
  browser(
    'eval',
    'document.body.textContent.includes("The task change could not be saved on this device.")',
  ),
  'false',
);
browser('open', new URL('completed', inbox).href);
browser('wait', '--text', second);
browser('wait', '--text', third);
process.stdout.write(
  'Task completion, Undo, and close passed, including close after failed Undo.\n',
);
