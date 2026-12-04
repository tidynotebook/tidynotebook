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
const title = 'Meet the team ' + randomUUID().slice(0, 8);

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

const inbox = new URL('/w/' + workspace + '/tasks/inbox', origin).href;
browser('set', 'viewport', '1440', '900');
browser('open', inbox);
const headerAdd = '.ui-page-header button[aria-controls="task-line"]';
const taskForm = '#task-line';
browser('wait', headerAdd);
assert.equal(browser('get', 'text', headerAdd), 'Add task');
browser('focus', headerAdd);
browser('press', 'Enter');
browser('wait', '#task-title');
assert.equal(
  browser(
    'eval',
    `document.querySelector('${taskForm}').hasAttribute('data-text-focus') &&
      getComputedStyle(document.querySelector('${taskForm}')).outlineWidth === '1px' &&
      getComputedStyle(document.querySelector('#task-title')).outlineWidth === '2px'`,
  ),
  'true',
);
browser('click', '#task-title');
assert.equal(
  browser(
    'eval',
    "getComputedStyle(document.querySelector('#task-title')).outlineStyle",
  ),
  '"none"',
);
assert.equal(
  browser('eval', 'document.querySelector("#task-line kbd") === null'),
  'true',
);
assert.equal(browser('get', 'attr', '#task-title', 'aria-required'), 'true');
const submitAdd = '#task-line button[type="submit"]';
assert.equal(browser('get', 'text', submitAdd), 'Add task');
assert.equal(browser('is', 'enabled', submitAdd), 'false');
assert.equal(browser('get', 'count', headerAdd), '0');
assert.equal(browser('get', 'count', '#task-line [role="checkbox"]'), '0');
const taskRowFill =
  'getComputedStyle(document.querySelector("#task-line")).backgroundColor';
const composerFill = browser('eval', taskRowFill);
assert.notEqual(composerFill, '"rgba(0, 0, 0, 0)"');
browser('fill', '#task-title', 'p1');
browser('wait', '#task-line [aria-label="Priority, P1"]');
assert.equal(browser('is', 'enabled', submitAdd), 'false');
browser('press', 'Enter');
assert.equal(browser('get', 'value', '#task-title'), 'p1');
browser('fill', '#task-title', title);
browser('click', '#task-title');
browser(
  'wait',
  '--fn',
  `document.activeElement?.id === 'task-title' && document.activeElement.value === ${JSON.stringify(title)}`,
);
const description = '[aria-label="Description"]';
function marks() {
  return JSON.parse(
    browser(
      'eval',
      'Array.from(document.querySelectorAll("#task-line mark"), node => node.textContent)',
    ),
  );
}
browser(
  'fill',
  '#task-title',
  'Review the budget every 2nd tuesday at 10am p2',
);
browser('wait', '[aria-label="Priority, P2"]');
assert.deepEqual(marks(), ['every 2nd tuesday', 'at 10am', 'p2']);
assert.equal(
  browser(
    'eval',
    'Array.from(document.querySelectorAll("#task-line mark")).every(mark => getComputedStyle(mark).color !== getComputedStyle(mark.parentElement).color)',
  ),
  'true',
);
browser('fill', '#task-title', 'Pay the parking fine fri 6pm p1');
assert.deepEqual(marks(), ['fri 6pm', 'p1']);
browser('press', 'Backspace');
assert.deepEqual(marks(), ['fri 6pm']);
browser('wait', '#task-line [aria-label="Priority"]');
browser('press', 'Backspace');
assert.equal(
  browser('get', 'value', '#task-title'),
  'Pay the parking fine fri 6pm',
);
browser('press', 'Backspace');
assert.deepEqual(marks(), []);
browser('wait', '#task-line [aria-label="Deadline, None"]');
browser('click', 'main h1');
waitFor(
  "document.querySelector('#task-title').value === 'Pay the parking fine '",
);
assert.equal(browser('eval', taskRowFill), composerFill);
browser('fill', '#task-title', title + ' p1');
browser('press', 'Tab');
waitFor('document.activeElement.matches(' + JSON.stringify(description) + ')');
waitFor(taskRowFill + ' !== "rgba(0, 0, 0, 0)"');
for (const name of [
  'Deadline, None',
  'Repeat, None',
  'Priority, P1',
  'Assignee, Me',
  'Reminder',
]) {
  browser('press', 'Tab');
  waitFor(
    `(document.activeElement.getAttribute('aria-label') || document.activeElement.textContent) === ${JSON.stringify(name)}`,
  );
}
browser('focus', description);
browser('press', 'Enter');
const check = '[aria-label=' + JSON.stringify('Complete ' + title) + ']';
browser('wait', check);
assert.equal(
  browser(
    'eval',
    "!!(document.querySelector('#task-title').compareDocumentPosition(document.querySelector('[data-task-row]')) & Node.DOCUMENT_POSITION_FOLLOWING)",
  ),
  'true',
);
browser(
  'wait',
  '--fn',
  "document.activeElement?.id === 'task-title' && document.activeElement.value === ''",
);
browser('click', 'main h1');
waitFor("!document.querySelector('#task-title')");
browser('click', headerAdd);
browser('press', 'Escape');
waitFor(
  'document.activeElement === document.querySelector(' +
    JSON.stringify(headerAdd) +
    ')',
);
const savedRow = '[data-task-row]:has(' + check + ') [data-task-list-row]';
browser('wait', savedRow);
const savedMenu =
  'button[aria-label=' + JSON.stringify('Actions for ' + title) + ']';
const savedMenuOpen = `document.querySelector(${JSON.stringify(savedMenu)})?.getAttribute('aria-expanded') === 'true'`;
const composerClosed = "!document.querySelector('#task-title')";

browser('click', headerAdd);
waitFor("document.activeElement?.id === 'task-title'");
browser('click', check);
waitFor(composerClosed);
const completing = '[aria-label=' + JSON.stringify('Completing ' + title) + ']';
waitFor(
  `!document.querySelector(${JSON.stringify(check + ', ' + completing)})`,
);
browser('find', 'role', 'link', 'click', '--name', 'Completed', '--exact');
const reopenSaved = '[aria-label=' + JSON.stringify('Reopen ' + title) + ']';
browser('wait', reopenSaved);
browser('click', reopenSaved);
waitFor(`!document.querySelector(${JSON.stringify(reopenSaved)})`);
browser('find', 'role', 'link', 'click', '--name', 'Inbox');
browser('wait', savedRow);

browser('click', headerAdd);
waitFor("document.activeElement?.id === 'task-title'");
browser('hover', savedRow);
browser('click', savedMenu);
waitFor(savedMenuOpen);
waitFor(composerClosed);
browser('press', 'Escape');

browser('open', inbox + '?add=1');
waitFor("document.activeElement?.id === 'task-title'");
browser('click', savedRow);
browser('wait', '[aria-label="Task actions"]');
waitFor(composerClosed);
browser('open', inbox);
browser('wait', savedRow);

browser('click', headerAdd);
const draftDescription = 'A draft description';
const draftTitle = 'A draft title';
const draftDescriptionField = '#task-line ' + description;
browser('wait', draftDescriptionField);
browser('fill', draftDescriptionField, draftDescription);
browser('hover', savedRow);
browser('click', savedMenu);
waitFor(savedMenuOpen);
assert.equal(browser('get', 'value', draftDescriptionField), draftDescription);
browser('press', 'Escape');
browser('fill', '#task-title', draftTitle);
browser('click', savedRow);
browser('wait', '[aria-label="Task actions"]');
assert.equal(browser('get', 'value', '#task-title'), draftTitle);
assert.equal(browser('get', 'value', draftDescriptionField), draftDescription);
browser('back');
browser('wait', '--fn', "location.pathname.endsWith('/tasks/inbox')");
browser('focus', '#task-title');
browser('press', 'Escape');
waitFor(composerClosed);

browser('focus', savedRow);
browser('press', 'Enter');
browser(
  'wait',
  '--fn',
  'Array.from(document.querySelectorAll(\'button[aria-label="Priority"]\')).some(button => button.textContent?.includes("P1"))',
);

browser('wait', '--fn', "location.pathname.split('/').length === 6");
browser(
  'wait',
  '--fn',
  'document.title.startsWith(' + JSON.stringify(title + ' - ') + ')',
);
const address = browser('get', 'url');
browser('back');
browser('wait', '--fn', "location.pathname.endsWith('/tasks/inbox')");
browser('open', address);
browser('wait', '[aria-label="Task actions"]');

function waitFor(condition: string) {
  browser('wait', '--fn', condition);
}
const assignee = 'button[aria-label^="Assignee, "]';
const search = 'input[placeholder="Search members"]';
browser('focus', assignee);
browser('press', 'Enter');
browser('wait', search);
browser('focus', search);
browser('press', 'ArrowUp');
waitFor("document.activeElement?.textContent.trim() === 'Unassigned'");
browser('press', 'ArrowDown');
waitFor(
  "document.activeElement?.matches('button[aria-checked]') && document.activeElement.textContent.trim() !== 'Unassigned'",
);
browser('press', 'ArrowUp');
browser('press', 'Enter');
waitFor(
  `document.activeElement === document.querySelector('${assignee}') && document.activeElement.getAttribute('aria-label') === 'Assignee, Unassigned'`,
);
browser('press', 'Enter');
browser('wait', search);
browser('fill', search, 'Unassigned');
browser('press', 'ArrowDown');
waitFor("document.activeElement?.getAttribute('aria-checked') === 'true'");
browser('press', 'Escape');
waitFor(
  `!document.querySelector('${search}') && document.activeElement === document.querySelector('${assignee}')`,
);

const priority = 'button[aria-label="Priority"]';
browser('click', priority);
assert.equal(
  browser(
    'eval',
    `Array.from(document.querySelectorAll('[role=menuitemradio]'), item => item.textContent.trim()).join(' ')`,
  ),
  '"P1 P2 P3 P4"',
);
const p2Mark = '[role=menuitemradio][data-menu-row="2"] [aria-hidden] > span';
assert.notEqual(
  browser(
    'eval',
    `getComputedStyle(document.querySelector('${p2Mark}')).backgroundColor`,
  ),
  '"rgba(0, 0, 0, 0)"',
);
browser('click', '[role=menuitemradio][data-menu-row="4"]');
waitFor(`document.querySelector('${priority}')?.textContent.trim() === 'P4'`);
const taskRow = '[data-task-row]:has(' + check + ') [data-task-list-row]';
waitFor(
  `document.querySelector(${JSON.stringify(taskRow)})?.textContent === ${JSON.stringify(title)}`,
);
browser('click', priority);
browser('click', '[role=menuitemradio][data-menu-row="1"]');
waitFor(
  `document.querySelector(${JSON.stringify(taskRow)})?.textContent === ${JSON.stringify(title + 'P1')}`,
);
for (const selector of [
  'button[aria-label^="Deadline, "]',
  'button[aria-label^="Repeat, "]',
  'button[aria-haspopup="dialog"]',
]) {
  const reminder = selector === 'button[aria-haspopup="dialog"]';
  const trigger = reminder ? 'button[data-reminder-test-trigger]' : selector;
  if (reminder)
    browser(
      'eval',
      "Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Add reminder')?.setAttribute('data-reminder-test-trigger','')",
    );
  browser('click', trigger);
  const target =
    'document.getElementById(document.querySelector(' +
    JSON.stringify(trigger) +
    ').getAttribute("aria-controls"))';
  waitFor(
    target +
      '?.contains(document.activeElement) && document.activeElement !== ' +
      target,
  );
  const controls =
    'Array.from(' +
    target +
    '.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]"))' +
    '.filter(control => control.tabIndex >= 0 && control.getClientRects().length)';
  browser('eval', controls + '.at(-1).focus()');
  browser('press', 'Tab');
  waitFor('document.activeElement === ' + controls + '[0]');
  browser('press', 'Shift+Tab');
  waitFor('document.activeElement === ' + controls + '.at(-1)');
  browser('press', 'Escape');
  waitFor(
    '!' +
      target +
      ' && document.activeElement === document.querySelector(' +
      JSON.stringify(trigger) +
      ')',
  );
  browser('click', trigger);
  browser('click', 'main h1');
  waitFor('!' + target);
}

browser('open', new URL('/w/' + workspace + '/tasks/inbox?add=1', origin).href);
browser('wait', '#task-title');
for (const [index, rowTitle] of [
  'Keyboard alpha ',
  'Keyboard beta ',
  'Keyboard gamma ',
].entries()) {
  browser('fill', '#task-title', rowTitle + title.slice(-8));
  if (index === 0) browser('click', submitAdd);
  else browser('press', 'Enter');
  waitFor(
    "document.activeElement?.id === 'task-title' && document.activeElement.value === ''",
  );
}
browser('press', 'Escape');
const rows =
  "Array.from(document.querySelectorAll('button[data-task-list-row]'))";
browser('eval', rows + '[0].focus()');
browser('press', 'ArrowDown');
waitFor('document.activeElement === ' + rows + '[1]');
browser('press', 'ArrowUp');
waitFor('document.activeElement === ' + rows + '[0]');
browser('press', 'Enter');
waitFor("location.pathname.split('/').length === 6");
browser('back');
waitFor("location.pathname.endsWith('/tasks/inbox')");
const owned =
  rows +
  ".findIndex(row => row.textContent.includes('Keyboard ') && row.textContent.includes(" +
  JSON.stringify(title.slice(-8)) +
  '))';
const index = Number(browser('eval', owned));
assert.ok(index >= 0);
browser('eval', rows + '[' + index + '].focus()');
const next = browser('eval', rows + '[' + (index + 1) + '].textContent');
const rowTitle = (index: number): string =>
  JSON.parse(
    browser(
      'eval',
      rows + '[' + index + '].querySelector("span.text-body").textContent',
    ),
  );
const completedTitle = rowTitle(index);
const nextTitle = rowTitle(index + 1);
const count = Number(browser('eval', rows + '.length'));
browser('press', 'Enter');
waitFor("location.pathname.split('/').length === 6");
browser('wait', '[aria-label="Task actions"]');
waitFor(
  'document.title.startsWith(' + JSON.stringify(completedTitle + ' - ') + ')',
);
browser('eval', rows + '[' + index + '].focus()');
browser('press', 'Space');
waitFor(rows + '.length === ' + (count - 1));
assert.equal(browser('eval', 'document.activeElement?.textContent'), next);

waitFor('document.title.startsWith(' + JSON.stringify(nextTitle + ' - ') + ')');
const completed = new URL('/w/' + workspace + '/tasks/completed', origin).href;
browser('open', completed);
const completedCheck =
  'button[aria-label=' + JSON.stringify('Reopen ' + completedTitle) + ']';
browser('wait', completedCheck);
browser('focus', completedCheck);
browser('press', 'Enter');
waitFor('!document.querySelector(' + JSON.stringify(completedCheck) + ')');

browser('open', inbox + '?add=1');
browser('wait', '#task-title');
browser('click', '#task-line button[aria-label="Deadline, None"]');
const deadlineRepeat =
  '[role="dialog"][aria-label="Deadline"] button[aria-label^="Repeat, "]';
const customRepeat = '[role="menuitemradio"][data-menu-row="custom"]';
const endDate = 'input[aria-label="End date"]';
const until = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
browser('wait', deadlineRepeat);
browser('click', deadlineRepeat);
browser('wait', customRepeat);
browser('click', customRepeat);
browser('fill', endDate, until);
browser('find', 'role', 'button', 'click', '--name', 'Back to deadline');
browser('click', deadlineRepeat);
browser('wait', endDate);
assert.equal(browser('get', 'value', endDate), until);
assert.equal(browser('get', 'attr', customRepeat, 'aria-checked'), 'true');
browser('open', inbox);
waitFor(rows + '.length === ' + count);

const checkLabel = 'Complete Keyboard alpha ' + title.slice(-8);
const keyboardCheck = 'button[aria-label=' + JSON.stringify(checkLabel) + ']';
const keyboardRowIndex = Number(
  browser(
    'eval',
    rows +
      '.findIndex(row => row.parentElement.querySelector(' +
      JSON.stringify(keyboardCheck) +
      '))',
  ),
);
assert.ok(keyboardRowIndex >= 0);
const checkFocus = browser(
  'eval',
  '(' +
    rows +
    '[' +
    (keyboardRowIndex + 1) +
    '] ?? ' +
    rows +
    '[' +
    (keyboardRowIndex - 1) +
    ']).textContent',
);
browser('focus', keyboardCheck);
browser('press', 'Enter');
waitFor(rows + '.length === ' + (count - 1));
assert.equal(
  browser('eval', 'document.activeElement?.textContent'),
  checkFocus,
);
browser('open', completed);
const reopenCheck =
  'button[aria-label=' +
  JSON.stringify('Reopen Keyboard alpha ' + title.slice(-8)) +
  ']';
browser('wait', reopenCheck);
browser('focus', reopenCheck);
browser('press', 'Enter');
waitFor('!document.querySelector(' + JSON.stringify(reopenCheck) + ')');
assert.equal(
  browser(
    'eval',
    'document.activeElement.matches("[data-task-list-row], main h1")',
  ),
  'true',
);

const today = new URL('/w/' + workspace + '/tasks/today', origin).href;
const upcoming = new URL('/w/' + workspace + '/tasks/upcoming', origin).href;
const future = new Date(Date.now() + 14 * 86_400_000);
const futureDate = future.toISOString().slice(0, 10);
const futureLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
}).format(future);
const notice = '#task-add-notice[role="status"][aria-live="polite"]';
const emptyTitleFocused =
  "document.activeElement?.id === 'task-title' && document.activeElement.value === ''";

browser('open', today + '?add=1');
browser('wait', '#task-title');
browser('fill', '#task-title', title + ' later ' + futureDate);
browser('press', 'Enter');
browser('wait', notice + ' a');
waitFor(emptyTitleFocused);
assert.equal(
  browser('get', 'text', notice),
  'Added to Upcoming, ' + futureLabel,
);
browser('click', notice + ' a');
waitFor('location.href === ' + JSON.stringify(upcoming));
browser(
  'wait',
  '[aria-label=' + JSON.stringify('Complete ' + title + ' later') + ']',
);

browser('open', today + '?add=1');
browser('wait', '#task-title');
browser('fill', '#task-title', title + ' with no deadline');
browser(
  'find',
  'role',
  'button',
  'click',
  '--name',
  'Deadline, Today',
  '--exact',
);
browser('find', 'role', 'button', 'click', '--name', 'Clear', '--exact');
browser('focus', '#task-title');
browser('press', 'Enter');
browser('wait', notice + ' a');
waitFor(emptyTitleFocused);
assert.equal(browser('get', 'text', notice), 'Added to Inbox');

browser('open', inbox + '?add=1');
browser('wait', '#task-title');
browser('fill', '#task-title', title + ' due today');
browser('press', 'Enter');
browser('wait', notice + ' a');
waitFor(emptyTitleFocused);
assert.equal(browser('get', 'text', notice), 'Added to Today, Today');
assert.equal(
  browser('get', 'attr', notice + ' a', 'href'),
  new URL(today).pathname,
);
waitFor('!document.querySelector(' + JSON.stringify(notice + ' a') + ')');
waitFor(emptyTitleFocused);
browser('fill', '#task-title', title + ' next');
browser('press', 'Enter');
browser(
  'wait',
  '[aria-label=' + JSON.stringify('Complete ' + title + ' next') + ']',
);
assert.equal(
  browser(
    'eval',
    '!!document.querySelector(' + JSON.stringify(notice + ' a') + ')',
  ),
  'false',
);

browser('open', inbox + '?add=1');
browser('wait', '#task-title');
browser(
  'fill',
  '#task-title',
  'Review reminder labels ' + futureDate + ' 09:00',
);
browser('wait', '#task-line mark');
const reminderButton = (label: string) =>
  '#task-line [aria-label=' + JSON.stringify('Reminder, ' + label) + ']';
function reminderChoice(name: string, role = 'button') {
  browser('find', 'role', role, 'click', '--name', name, '--exact');
}
reminderChoice('Reminder');
browser('focus', '[role="menuitemradio"][data-menu-row="60"]');
browser('press', 'ArrowDown');
waitFor("document.activeElement?.textContent.trim() === '1 day before'");
browser('press', 'Enter');
reminderChoice('Add reminder');
browser('wait', reminderButton('1 day before'));
browser('click', reminderButton('1 day before'));
reminderChoice('At the deadline', 'menuitemradio');
reminderChoice('Add reminder');
browser('wait', reminderButton('2 reminders'));
browser('click', reminderButton('2 reminders'));
browser(
  'eval',
  'Array.from(document.querySelectorAll("[role=dialog] button")).find(button => button.textContent.trim() === "Remove 1 day before").focus()',
);
browser('press', 'Enter');
waitFor(
  "document.activeElement?.textContent.trim() === 'Remove At the deadline'",
);
browser('wait', reminderButton('At the deadline'));
browser('press', 'Enter');
waitFor("document.activeElement?.textContent.trim() === 'Before the deadline'");

reminderChoice('At a time');
browser('wait', '[aria-label="Calendar"]');
reminderChoice('Add reminder');
browser('wait', reminderButton('09:00'));
browser('click', reminderButton('09:00'));
reminderChoice('Remove ' + futureLabel + ', 09:00');
reminderChoice('At a time');
const otherDate = new Date(future.getTime() - 86_400_000);
const selectedDay = '[role="dialog"] [role="grid"] button[tabindex="0"]';
browser('wait', selectedDay);
browser('focus', selectedDay);
browser('press', 'ArrowLeft');
browser('press', 'Enter');
const reminderTime = '[role="dialog"] input[placeholder="HH:MM"]';
assert.equal(browser('get', 'attr', reminderTime, 'type'), 'text');
browser('fill', reminderTime, '13:60');
browser('wait', '--text', 'Enter a 24-hour time, such as 13:30.');
assert.equal(browser('get', 'attr', reminderTime, 'aria-invalid'), 'true');
waitFor(
  "Array.from(document.querySelectorAll('[role=dialog] button')).some(button => button.textContent.trim() === 'Add reminder' && button.disabled)",
);
browser('fill', reminderTime, '13:30');
assert.equal(browser('get', 'attr', reminderTime, 'aria-invalid'), 'false');
reminderChoice('Add reminder');
const otherLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
}).format(otherDate);
browser('wait', reminderButton(otherLabel + ', 13:30'));
browser('focus', '#task-title');
browser('press', 'Enter');
browser('wait', notice + ' a');
browser('click', notice + ' a');
const reminderRow =
  '[data-task-row]:has([aria-label="Complete Review reminder labels"]) [data-task-list-row]';
browser('wait', reminderRow);
browser('click', reminderRow);
const exactReminder =
  '[aria-label=' +
  JSON.stringify('Remove reminder, ' + otherLabel + ', 13:30') +
  ']';
browser('wait', exactReminder);
browser('reload');
browser('wait', exactReminder);

browser('set', 'viewport', '390', '844');
browser('open', inbox);
browser('wait', headerAdd);
browser('click', headerAdd);
browser('wait', '#task-title');
assert.equal(
  browser('eval', 'document.querySelector("#task-line kbd") === null'),
  'true',
);
browser('press', 'Escape');

browser('set', 'viewport', '1440', '900');
browser('open', address);
const editTitle = '[aria-label^="Edit task name,"]';
const titleField = 'textarea[aria-label="Task name"]';
const descriptionField = 'textarea[aria-label="Description"]';
browser('wait', editTitle);
waitFor(
  String.raw`Array.from(document.querySelectorAll('span')).some(span => /^Added by you, today \d{2}:\d{2}\.$/.test(span.textContent))`,
);
browser('focus', editTitle);
browser('press', 'Enter');
browser('fill', titleField, title + ' updated');
browser('press', 'Enter');
const updatedTitle =
  '[aria-label=' +
  JSON.stringify('Edit task name, ' + title + ' updated') +
  ']';
browser('wait', updatedTitle);
waitFor(
  `document.activeElement === document.querySelector(${JSON.stringify(updatedTitle)})`,
);
browser('click', '[aria-label="Edit description"]');
browser('fill', descriptionField, 'Ask for a Thursday morning slot.');
browser('press', 'Tab');
browser('wait', '--text', 'Ask for a Thursday morning slot.');
browser('click', updatedTitle);
browser('fill', titleField, 'Discard this');
browser('press', 'Escape');
browser('wait', updatedTitle);
assert.equal(
  browser(
    'eval',
    `document.querySelector(${JSON.stringify(titleField)}) === null`,
  ),
  'true',
);
browser('reload');
browser('wait', updatedTitle);
browser('wait', '--text', 'Ask for a Thursday morning slot.');

browser('set', 'device', 'iPhone 12');
browser('open', inbox);
browser('wait', headerAdd);
browser('click', headerAdd);
browser('wait', '#task-title');
assert.equal(
  browser('eval', 'document.querySelector("#task-line kbd") === null'),
  'true',
);
const options = '#task-line [aria-label="Task options"]';
browser(
  'fill',
  '#task-title',
  'Review the budget every 2nd tuesday at 10am p2',
);
waitFor(
  `document.querySelector('${options}').parentElement.hasAttribute('data-scroll-end')`,
);
assert.equal(
  browser(
    'eval',
    `(() => {
      const options = document.querySelector('${options}');
      const bounds = Array.from(options.querySelectorAll('button'), button => button.getBoundingClientRect());
      return options.scrollWidth > options.clientWidth &&
        options.querySelector('svg').getBoundingClientRect().left === document.querySelector('#task-title').getBoundingClientRect().left &&
        getComputedStyle(options.parentElement, '::after').backgroundImage !== 'none' &&
        bounds.every(box => box.top === bounds[0].top && box.height >= 44 && box.width >= 44);
    })()`,
  ),
  'true',
);
browser(
  'eval',
  `document.querySelector('${options}').scrollBy(document.querySelector('${options}').scrollWidth, 0)`,
);
waitFor(`(() => {
  const column = document.querySelector('${options}').parentElement;
  return column.hasAttribute('data-scroll-start') &&
    !column.hasAttribute('data-scroll-end') &&
    getComputedStyle(column, '::before').backgroundImage !== 'none';
})()`);
assert.equal(
  browser(
    'eval',
    `document.querySelector('${taskForm}').getBoundingClientRect().left === document.querySelector('main h1').getBoundingClientRect().left`,
  ),
  'true',
);
browser('fill', '#task-title', 'Discard this phone draft');
browser('set', 'viewport', '390', '300');
waitFor(
  `document.querySelector('${submitAdd}').getBoundingClientRect().bottom <= window.visualViewport.height`,
);
browser('find', 'role', 'button', 'click', '--name', 'Cancel', '--exact');
waitFor(composerClosed);
waitFor(`document.activeElement?.matches(${JSON.stringify(headerAdd)})`);
browser('set', 'viewport', '390', '844');
browser('open', inbox + '?add=1&title=Discard%20this%20draft');
waitFor("document.activeElement?.id === 'task-title'");
browser('find', 'role', 'button', 'click', '--name', 'Cancel', '--exact');
waitFor(composerClosed);
waitFor("!new URLSearchParams(location.search).has('add')");
browser('open', address);
browser('wait', updatedTitle);
browser('click', updatedTitle);
browser('fill', titleField, 'Discard on phone');
browser('press', 'Escape');
browser('wait', '[role="dialog"] ' + updatedTitle);
assert.equal(
  browser(
    'eval',
    `document.querySelector(${JSON.stringify(titleField)}) === null`,
  ),
  'true',
);
