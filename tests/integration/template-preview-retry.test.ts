import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { registerHooks } from 'node:module';
import { Window } from 'happy-dom';
import { act, createElement, useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import {
  reads,
  creations,
  templateId,
  templateNote,
  setCreationError,
  setTemplateAvailability,
  setDuplicateTemplates,
} from './support/template-dialog-fixture.ts';

const browser = new Window({ url: 'http://localhost/' });
const globals = [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'Element',
  'Node',
  'MutationObserver',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const name of globals) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  const value: unknown = browser[name];
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value:
      typeof value === 'function' && /^[a-z]/.test(name)
        ? value.bind(browser)
        : value,
  });
}
const originalAct = Object.getOwnPropertyDescriptor(
  globalThis,
  'IS_REACT_ACT_ENVIRONMENT',
);
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  value: true,
});
const fixtureUrl = new URL(
  './support/template-dialog-fixture.ts',
  import.meta.url,
).href;
const boundaries = new Set([
  '../../app.js',
  '../../shell/files.js',
  './templates.js',
  '../notes/new-note.js',
  './template-preview.js',
]);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      (context.parentURL?.endsWith(
        '/features/templates/new-from-template-dialog.js',
      ) ||
        context.parentURL?.endsWith(
          '/features/templates/template-choices.js',
        )) &&
      boundaries.has(specifier)
    )
      return { url: fixtureUrl, shortCircuit: true };
    return next(specifier, context);
  },
});
const { createRoot } = await import('react-dom/client');
const { NewFromTemplateDialog } =
  await import('../../apps/web/dist/features/templates/new-from-template.js');
const container = document.createElement('div');
document.body.append(container);
const root = createRoot(container);
const originalFetch = globalThis.fetch;
let serverReads = 0;
globalThis.fetch = () => {
  serverReads += 1;
  return Promise.reject(new TypeError('The connection is unavailable.'));
};

/** The address that the router shows now. */
let address = '';
function LocationProbe() {
  const location = useLocation();
  address = `${location.pathname}${location.search}`;
  return null;
}

function Dialog({
  workspaceId,
  frameNotices = false,
}: {
  readonly workspaceId: string;
  readonly frameNotices?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  return createElement(
    'div',
    null,
    createElement(
      'button',
      { onClick: () => setOpen(true) },
      'Open template dialog',
    ),
    createElement('section', { 'aria-label': 'Frame notices' }, problem),
    createElement(NewFromTemplateDialog, {
      workspaceId,
      folder: 'Meetings',
      open,
      onClose: () => setOpen(false),
      onCreationStart: frameNotices ? () => setProblem : undefined,
    }),
  );
}
/** Mount the template dialog for a workspace. */
async function show(workspaceId: string, frameNotices = false): Promise<void> {
  await act(async () => {
    // The shell keys this dialog by workspace, so navigation remounts it.
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/w/one/notes/n1'] },
        createElement(LocationProbe),
        createElement(Dialog, { key: workspaceId, workspaceId, frameNotices }),
      ),
    );
  });
  await settle();
}
/** Let the lazy preview module and deferred values settle. */
async function settle(): Promise<void> {
  for (let round = 0; round < 3; round += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
}
/** Find a button by its text or accessible label. */
function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll('button')].find(
    (candidate) =>
      candidate.textContent === label ||
      candidate.getAttribute('aria-label') === label ||
      candidate.textContent?.startsWith(label),
  );
  assert.ok(found, `Missing button: ${label}`);
  return found;
}
/** Click a button. */
async function click(label: string): Promise<void> {
  await act(async () => button(label).click());
}
/** The input of a labelled field. */
function field(id: string): HTMLInputElement {
  const found = document.body.querySelector(`#${id}`);
  assert.ok(found instanceof window.HTMLInputElement, `Missing field: ${id}`);
  return found;
}
/** Type a value into a React field. */
async function type(id: string, value: string): Promise<void> {
  const input = field(id);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set?.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
/** The Save in field, a button named by its label and its value. */
function saveIn(): HTMLButtonElement {
  const found = document.body.querySelector('#template-note-folder');
  assert.ok(
    found instanceof window.HTMLButtonElement,
    'Missing field: Save in',
  );
  return found;
}
/** Submit the dialog form, as Enter in a field does. */
async function submit(): Promise<void> {
  const form = document.body.querySelector('[role="dialog"] form');
  assert.ok(form);
  assert.equal(form.hasAttribute('column'), false);
  assert.equal(
    form.querySelector('.ui-dialog-footer')?.hasAttribute('column'),
    false,
  );
  await act(async () =>
    form.dispatchEvent(
      new window.Event('submit', { bubbles: true, cancelable: true }),
    ),
  );
}
/** Today in the written form of a date, as the name default uses it. */
function todayText(): string {
  const now = new Date();
  return [
    String(now.getFullYear()).padStart(4, '0'),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
}
/** Choose the Meeting template and finish its read with this text. */
async function chooseMeeting(text: string): Promise<void> {
  await click('Meeting');
  const read = reads.shift();
  assert.ok(read);
  await act(async () => read.finish(templateNote(text)));
  await settle();
}

await test('a failed preview retries the same selection and guards creation until success', async () => {
  await show('workspace-a');
  assert.equal(
    reads.length,
    1,
    'The first template reads its preview on open.',
  );
  assert.ok(
    document.activeElement === field('search-templates'),
    'Focus returns to the expected element.',
  );
  assert.equal(button('Meeting').getAttribute('aria-pressed'), 'true');
  assert.equal(button('Create note').disabled, true);
  await click('Meeting');
  assert.equal(button('Meeting').getAttribute('aria-pressed'), 'true');
  const first = reads.shift();
  assert.ok(first);
  assert.equal(first.fileId, templateId);
  assert.equal(button('Create note').disabled, true);
  await act(async () => first.finish(null));
  assert.equal(serverReads, 1);
  assert.match(
    document.body.textContent ?? '',
    /Can't load this template. It is not on this device./,
  );
  assert.equal(button('Create note').disabled, true);

  // No second click on the template. Retry must read the retained selection.
  await click('Try again');
  const retry = reads.shift();
  assert.ok(retry);
  assert.equal(retry.fileId, first.fileId);
  assert.equal(retry.workspaceId, first.workspaceId);
  assert.match(document.body.textContent ?? '', /Loading preview/);
  assert.equal(button('Create note').disabled, true);
  await click('Create note');
  assert.equal(creations.length, 0);
  await act(async () => retry.finish(templateNote('Recovered meeting text')));
  await settle();
  assert.match(document.body.textContent ?? '', /Recovered meeting text/);
  assert.ok(
    document.body.querySelector('section[aria-label="Preview of Meeting"]'),
  );
  assert.equal(button('Create note').disabled, false);
  await click('Create note');
  assert.deepEqual(creations.at(-1), {
    folder: 'Meetings',
    text: 'Recovered meeting text',
    name: `Meeting ${todayText()}`,
  });
});

await test('a retry completion from the previous workspace cannot replace the new preview', async () => {
  await show('workspace-old');
  await click('Meeting');
  const first = reads.shift();
  assert.ok(first);
  await act(async () => first.finish(null));
  await click('Try again');
  const oldRetry = reads.shift();
  assert.ok(oldRetry);

  await show('workspace-new');
  assert.equal(button('Create note').disabled, true);
  await click('Meeting');
  const current = reads.shift();
  assert.ok(current);
  assert.equal(current.workspaceId, 'workspace-new');
  await act(async () => current.finish(templateNote('Current workspace text')));
  await settle();
  assert.equal(button('Create note').disabled, false);
  await act(async () => oldRetry.finish(templateNote('Stale workspace text')));
  assert.match(document.body.textContent ?? '', /Current workspace text/);
  assert.doesNotMatch(document.body.textContent ?? '', /Stale workspace text/);
  assert.equal(button('Create note').disabled, false);
});

await test('creation errors reach the frame and remain after the dialog closes until success clears them', async () => {
  const message = 'The note could not be made on this device.';
  setCreationError(message);
  await show('workspace-error', true);
  await chooseMeeting('Create error test');
  await click('Create note');
  const notices = document.body.querySelector(
    'section[aria-label="Frame notices"]',
  );
  assert.equal(notices?.textContent, message);
  assert.equal(document.body.querySelectorAll('[role="alert"]').length, 0);
  assert.equal(document.body.querySelector('[role="dialog"]'), null);
  setCreationError(null);
  await click('Open template dialog');
  await settle();
  assert.equal(notices?.textContent, message);
  await chooseMeeting('Create success test');
  await click('Create note');
  assert.equal(notices?.textContent, '');
});

await test('selecting the same template keeps its pending read and ready preview', async () => {
  await show('workspace-repeat');
  await click('Meeting');
  const preview = reads.shift();
  assert.ok(preview);
  await click('Meeting');
  assert.equal(reads.length, 0, 'The pending selection must keep its read.');
  await act(async () => preview.finish(templateNote('Meeting preview text')));
  await settle();
  assert.equal(button('Create note').disabled, false);
  await click('Meeting');
  assert.equal(reads.length, 0, 'The ready selection needs no new read.');
  assert.match(document.body.textContent ?? '', /Meeting preview text/);
});

await test('the preview shows the rendered note with the date, the time and the typed name', async () => {
  await show('workspace-render');
  await chooseMeeting('# {{title}}\n\nOn {{date}} at {{time}}\n');
  const region = (): string =>
    document.body.querySelector('[role="region"][aria-label="The new note"]')
      ?.textContent ?? '';
  assert.match(
    region(),
    new RegExp(
      `^# Meeting ${todayText()}\n\nOn ${todayText()} at \\d\\d:\\d\\d\n$`,
    ),
  );
  assert.doesNotMatch(region(), /\{\{/);
  assert.equal(field('template-note-name').value, `Meeting ${todayText()}`);
  await type('template-note-name', 'Kickoff');
  await settle();
  assert.match(region(), /^# Kickoff\n/);
  assert.equal(
    document.body
      .querySelector('[role="region"][aria-label="The new note"]')
      ?.getAttribute('data-path'),
    'Meetings/Kickoff.md',
  );
  await submit();
  assert.deepEqual(creations.at(-1), {
    folder: 'Meetings',
    text: '# {{title}}\n\nOn {{date}} at {{time}}\n',
    name: 'Kickoff',
  });
});

await test('the last used template is remembered for this workspace and falls back after removal', async () => {
  setDuplicateTemplates(true);
  try {
    await show('workspace-last');
    const first = reads.shift();
    assert.equal(first?.fileId, templateId);
    const second = document.body.querySelector<HTMLButtonElement>(
      'button[aria-pressed="false"]',
    );
    assert.ok(second);
    await act(async () => second.click());
    const chosen = reads.shift();
    assert.equal(chosen?.fileId, 'second-template');
    assert.ok(chosen);
    await act(async () => chosen.finish(templateNote('Last used')));
    await settle();
    await click('Create note');
    await click('Open template dialog');
    await settle();
    assert.equal(reads.shift()?.fileId, 'second-template');
    assert.ok(
      document.activeElement === field('search-templates'),
      'Focus returns to the expected element.',
    );
    await show('workspace-other');
    assert.equal(reads.shift()?.fileId, templateId);
  } finally {
    setDuplicateTemplates(false);
  }
  await show('workspace-reset');
  reads.shift();
  await show('workspace-last');
  assert.equal(reads.shift()?.fileId, templateId);
});

await test('the name is checked for empty, invalid characters and a clash in the folder', async () => {
  await show('workspace-names');
  await chooseMeeting('Body');
  const count = creations.length;
  const problem = (): string =>
    document.body.querySelector('#template-note-name-error')?.textContent ?? '';
  await type('template-note-name', '   ');
  await submit();
  assert.equal(creations.length, count);
  assert.match(problem(), /Type a note name/);
  await type('template-note-name', 'a/b');
  assert.match(problem(), /cannot contain a slash/);
  await type('template-note-name', 'plan');
  assert.match(problem(), /A note named plan is already in this folder/);
  await submit();
  assert.equal(creations.length, count);
  assert.equal(document.body.querySelectorAll('[role="dialog"]').length, 1);
  await type('template-note-name', 'Plan 2');
  assert.equal(problem(), '');
  await submit();
  assert.deepEqual(creations.at(-1), {
    folder: 'Meetings',
    text: 'Body',
    name: 'Plan 2',
  });
});

await test('Save in opens the folder tree in the same dialog and creates the note there', async () => {
  await show('workspace-folder');
  await chooseMeeting('Body');
  assert.equal(saveIn().getAttribute('aria-expanded'), 'false');
  assert.equal(
    saveIn().getAttribute('aria-labelledby'),
    'template-note-folder-label template-note-folder',
  );
  await act(async () => saveIn().click());
  const tree = document.body.querySelector('[role="tree"]');
  assert.ok(tree);
  assert.equal(document.body.querySelectorAll('[role="dialog"]').length, 1);
  assert.ok(tree.closest('[role="dialog"]'));
  // The details stay: the folder choice does not replace the dialog body.
  assert.ok(field('template-note-name'));
  const chosen = tree.querySelector('[aria-selected="true"]');
  assert.match(chosen?.textContent ?? '', /Meetings/);
  // Escape closes the tree only.
  await act(async () =>
    tree.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    ),
  );
  assert.equal(document.body.querySelector('[role="tree"]'), null);
  assert.equal(document.body.querySelectorAll('[role="dialog"]').length, 1);
  await act(async () => saveIn().click());
  await click('Open Projects');
  const launch = [
    ...document.body.querySelectorAll<HTMLElement>('[role="treeitem"]'),
  ].find((row) => row.textContent === 'Launch');
  assert.ok(launch);
  await act(async () => launch.click());
  assert.equal(document.body.querySelector('[role="tree"]'), null);
  assert.match(saveIn().textContent ?? '', /Launch/);
  assert.equal(field('template-note-name').value, `Meeting ${todayText()}`);
  await click('Create note');
  assert.deepEqual(creations.at(-1), {
    folder: 'Projects/Launch',
    text: 'Body',
    name: `Meeting ${todayText()}`,
  });
});

await test('Back restores list focus and Manage templates sits in the header', async () => {
  const width = window.innerWidth;
  window.innerWidth = 390;
  try {
    await show('workspace-back');
    const search = field('search-templates');
    await chooseMeeting('Back preview');
    let focusedWhileHidden = true;
    search.addEventListener('focus', () => {
      focusedWhileHidden = search.closest('.hidden') !== null;
    });
    await click('Back to templates');
    assert.ok(
      document.activeElement === field('search-templates'),
      'Focus returns to the expected element.',
    );
    assert.equal(focusedWhileHidden, false);
    const manage = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Manage templates"]',
    );
    assert.ok(manage);
    // The control is in the title row, before the list, and it is no link to
    // a Settings route.
    assert.equal(
      manage.closest('header')?.querySelector('h2,h3')?.textContent,
      'New note from template',
    );
    assert.equal(document.body.querySelector('a[href*="settings"]'), null);
    // It closes the dialog and opens Settings at Templates over the same page.
    await act(async () => manage.click());
    await settle();
    assert.equal(document.body.querySelector('[role="dialog"]'), null);
    assert.equal(address, '/w/one/notes/n1?settings=templates');
  } finally {
    window.innerWidth = width;
  }
});

await test('the desktop template chooser uses one heading to name the dialog', async () => {
  await show('workspace-desktop-title');
  const dialog = document.body.querySelector('[role="dialog"]');
  assert.ok(dialog);
  const headings = [...dialog.querySelectorAll('h2, h3')].filter(
    (heading) => heading.textContent === 'New note from template',
  );
  assert.equal(headings.length, 1);
  assert.ok(headings[0]?.id);
  assert.equal(dialog.getAttribute('aria-labelledby'), headings[0].id);
  assert.ok(headings[0].closest('header'));
});

await test('touch template navigation leaves the keyboard closed until search is selected', async () => {
  const width = window.innerWidth;
  window.innerWidth = 390;
  const points = Object.getOwnPropertyDescriptor(navigator, 'maxTouchPoints');
  Object.defineProperty(navigator, 'maxTouchPoints', {
    configurable: true,
    value: 1,
  });
  try {
    await show('workspace-touch');
    const search = field('search-templates');
    assert.ok(
      document.activeElement !== search,
      'Search waits for a direct field tap.',
    );
    assert.ok(
      document.activeElement ===
        document.body.querySelector('.ui-sheet-header h2'),
      'Focus returns to the expected element.',
    );
    await chooseMeeting('Touch preview');
    await click('Back to templates');
    assert.ok(
      document.activeElement === button('Meeting'),
      'Focus returns to the expected element.',
    );
    assert.ok(
      document.activeElement !== search,
      'Search waits for a direct field tap.',
    );
    await act(async () => search.focus());
    assert.ok(
      document.activeElement === search,
      'Focus returns to the expected element.',
    );
  } finally {
    window.innerWidth = width;
    if (points === undefined)
      Reflect.deleteProperty(navigator, 'maxTouchPoints');
    else Object.defineProperty(navigator, 'maxTouchPoints', points);
  }
});

await test('the phone template list has no preselected row', async () => {
  const width = window.innerWidth;
  window.innerWidth = 390;
  try {
    await show('workspace-phone-list');
    assert.equal(button('Meeting').getAttribute('aria-pressed'), null);
    assert.equal(button('Meeting').classList.contains('bg-active'), false);
    await chooseMeeting('Phone choice');
    await click('Back to templates');
    assert.equal(button('Meeting').getAttribute('aria-pressed'), null);
  } finally {
    window.innerWidth = width;
  }
});

await test('an incomplete list with no available templates does not claim a search miss', async () => {
  setTemplateAvailability({ empty: true, partial: true });
  try {
    await show('workspace-partial');
    assert.match(
      document.body.textContent ?? '',
      /Some templates may be missing/,
    );
    assert.doesNotMatch(
      document.body.textContent ?? '',
      /No template matches|No templates yet/,
    );
  } finally {
    setTemplateAvailability({ empty: false, partial: false });
  }
});

await test('rows show only the name, and the subfolder only for a repeated name', async () => {
  setDuplicateTemplates(true);
  try {
    await show('workspace-duplicates');
    const initialRead = reads.shift();
    assert.equal(initialRead?.fileId, templateId);
    const choices = [...document.body.querySelectorAll('button[aria-pressed]')];
    assert.equal(choices.length, 2);
    assert.equal(choices[0]?.textContent, 'MeetingFirst');
    assert.equal(choices[1]?.textContent, 'MeetingSecond');
  } finally {
    setDuplicateTemplates(false);
  }
  await show('workspace-single');
  assert.equal(button('Meeting').textContent, 'Meeting');
  assert.doesNotMatch(
    document.body.textContent ?? '',
    /From the "Templates" folder/,
  );
});

after(async () => {
  await act(async () => root.unmount());
  hooks.deregister();
  globalThis.fetch = originalFetch;
  for (const name of globals) {
    const original = originals.get(name);
    if (original === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, original);
  }
  if (originalAct === undefined)
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  else
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', originalAct);
  await browser.happyDOM.close();
});
