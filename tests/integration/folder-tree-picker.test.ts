import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { registerHooks } from 'node:module';
import { Window } from 'happy-dom';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from '@tidynotebook/storage-browser';
import { act, createElement, useState } from 'react';
import {
  dailySaves,
  folderNotes,
  moves,
  templateSaves,
} from './support/folder-picker-fixture.ts';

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
const originalAct = Object.getOwnPropertyDescriptor(
  globalThis,
  'IS_REACT_ACT_ENVIRONMENT',
);
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const originalWindowFetch = Object.getOwnPropertyDescriptor(browser, 'fetch');
let unexpectedNetwork = 0;
/** Refuse a service request outside the existing controlled fixtures. */
async function refuseNetwork(): Promise<never> {
  unexpectedNetwork += 1;
  throw new Error('Unexpected folder picker fixture request');
}
Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  value: refuseNetwork,
});
Object.defineProperty(browser, 'fetch', {
  configurable: true,
  value: refuseNetwork,
});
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
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  value: true,
});
const fixtureUrl = new URL(
  './support/folder-picker-fixture.ts',
  import.meta.url,
).href;
const boundaries = new Map([
  [
    '/features/daily-notes/daily-template-picker.js',
    new Set(['../../shell/files.js', '../templates/templates.js']),
  ],
  ['/features/folders/folder-dialogs.js', new Set(['./apply-moves.js'])],
  [
    '/features/templates/template-settings.js',
    new Set(['../../shell/files.js', './templates.js']),
  ],
  [
    '/features/daily-notes/daily-note-settings.js',
    new Set(['../../shell/files.js', './daily-notes.js']),
  ],
]);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    for (const [parent, specifiers] of boundaries)
      if (context.parentURL?.endsWith(parent) && specifiers.has(specifier))
        return { url: fixtureUrl, shortCircuit: true };
    return next(specifier, context);
  },
});
const { createRoot } = await import('react-dom/client');
const { FolderTreePicker } =
  await import('../../apps/web/dist/features/folders/folder-tree-picker.js');
const { NewFolderDialog, MoveItemsDialog } =
  await import('../../apps/web/dist/features/folders/folders.js');
const { TemplateSettingsFields } =
  await import('../../apps/web/dist/features/templates/template-settings.js');
const { DailyNoteSettingsFields } =
  await import('../../apps/web/dist/features/daily-notes/daily-note-settings.js');
// The move write is replaced, so the store only has to exist.
const store = await openLocalStore('http://localhost', {
  indexedDB: new IDBFactory(),
  IDBKeyRange,
  databaseName: `folder-tree-picker-${crypto.randomUUID()}`,
});
const container = document.createElement('div');
document.body.append(container);
const root = createRoot(container);

const folders = [
  'Daily',
  'Projects',
  'Projects/Launch',
  'Projects/Research',
  'Templates',
];

let renders = 0;
/** Mount a fresh element, so no state carries over from a previous test. */
async function render(
  element: ReturnType<typeof createElement>,
): Promise<void> {
  renders += 1;
  await act(async () =>
    root.render(createElement('div', { key: String(renders) }, element)),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
function rows(): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('[role="treeitem"]')];
}
function row(name: string): HTMLElement {
  const found = rows().find((candidate) =>
    candidate.textContent?.startsWith(name),
  );
  assert.ok(found, `Missing row: ${name}`);
  return found;
}
function names(): string[] {
  return rows().map((candidate) => candidate.textContent ?? '');
}
function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll('button')].find(
    (candidate) =>
      candidate.textContent === label ||
      candidate.getAttribute('aria-label') === label,
  );
  assert.ok(found, `Missing button: ${label}`);
  return found;
}
async function press(key: string): Promise<void> {
  const target = document.activeElement;
  assert.ok(target);
  await act(async () =>
    target.dispatchEvent(
      new window.KeyboardEvent('keydown', { key, bubbles: true }),
    ),
  );
}
async function type(id: string, value: string): Promise<void> {
  const input = document.getElementById(id);
  assert.ok(input, `Missing field: ${id}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set?.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
function fieldOf(label: string): HTMLInputElement {
  const found = [...document.body.querySelectorAll('label')].find(
    (candidate) => candidate.textContent === label,
  );
  const input = found?.htmlFor
    ? document.getElementById(found.htmlFor)
    : [...document.body.querySelectorAll('input')].find(
        (candidate) => candidate.getAttribute('aria-label') === label,
      );
  assert.ok(
    input instanceof window.HTMLInputElement,
    `Missing field: ${label}`,
  );
  return input;
}

/** A host that keeps the chosen folder, as each caller does. */
function Picker(props: { readonly start: string }) {
  const [selected, setSelected] = useState(props.start);
  return createElement(
    'div',
    null,
    createElement('output', null, selected),
    createElement(FolderTreePicker, {
      folders,
      selected,
      onSelect: setSelected,
      label: 'Save in',
      autoFocus: true,
    }),
  );
}

await test('the tree opens at the chosen folder and has the ARIA of the sidebar tree', async () => {
  await render(createElement(Picker, { start: 'Projects/Research' }));
  const tree = document.body.querySelector('[role="tree"]');
  assert.equal(tree?.getAttribute('aria-label'), 'Save in');
  assert.deepEqual(names(), [
    'All notes',
    'Daily',
    'Projects',
    'Launch',
    'Research',
    'Templates',
  ]);
  const research = row('Research');
  assert.equal(research.getAttribute('aria-selected'), 'true');
  assert.equal(research.getAttribute('aria-level'), '2');
  assert.equal(research.tabIndex, 0);
  assert.equal(document.activeElement, research);
  assert.equal(row('Projects').getAttribute('aria-expanded'), 'true');
  assert.equal(row('Daily').getAttribute('aria-expanded'), null);
  assert.equal(row('Daily').tabIndex, -1);
  assert.equal(
    rows().filter((one) => one.getAttribute('aria-selected') === 'true').length,
    1,
  );
});

await test('arrow keys move, close and open, and Enter chooses a row', async () => {
  await render(createElement(Picker, { start: 'Projects/Research' }));
  await press('ArrowLeft');
  assert.equal(document.activeElement, row('Projects'));
  await press('ArrowLeft');
  assert.equal(row('Projects').getAttribute('aria-expanded'), 'false');
  assert.ok(!names().includes('Research'));
  await press('ArrowRight');
  assert.equal(row('Projects').getAttribute('aria-expanded'), 'true');
  await press('ArrowRight');
  assert.equal(document.activeElement, row('Launch'));
  await press('ArrowDown');
  await press('ArrowDown');
  assert.equal(document.activeElement, row('Templates'));
  await press('Home');
  assert.equal(document.activeElement, row('All notes'));
  await press('End');
  assert.equal(document.activeElement, row('Templates'));
  await press('ArrowUp');
  await press('ArrowUp');
  await press('Enter');
  assert.equal(
    document.body.querySelector('output')?.textContent,
    'Projects/Launch',
  );
  assert.equal(row('Launch').getAttribute('aria-selected'), 'true');
  await press('Home');
  await press(' ');
  assert.equal(document.body.querySelector('output')?.textContent, '');
});

await test('New folder here names a folder inside the chosen one and chooses it', async () => {
  await render(createElement(Picker, { start: 'Projects' }));
  await act(async () => button('New folder in Projects').click());
  const draft = fieldOf('Folder name').closest('[role="treeitem"]');
  assert.ok(draft);
  assert.ok(draft.closest('[role="tree"]'));
  assert.equal(draft.previousElementSibling, row('Projects'));
  assert.equal(draft.getAttribute('aria-level'), '2');
  assert.equal(document.body.querySelector('label'), null);
  assert.throws(() => button('Add folder'));
  assert.throws(() => button('Cancel'));
  await type(fieldOf('Folder name').id, 'launch');
  await act(async () => button('Create folder').click());
  assert.match(
    document.body.textContent ?? '',
    /A folder named Projects\/launch already exists/,
  );
  await type(fieldOf('Folder name').id, 'a\\b');
  await act(async () => button('Create folder').click());
  assert.match(document.body.textContent ?? '', /backslash/);
  await type(fieldOf('Folder name').id, 'Archive');
  await act(async () => button('Create folder').click());
  assert.equal(
    document.body.querySelector('output')?.textContent,
    'Projects/Archive',
  );
  assert.equal(row('Archive').getAttribute('aria-selected'), 'true');
  assert.equal(row('Archive').getAttribute('aria-level'), '2');
});

await test('New folder chooses its parent in the tree field and creates inside it', async () => {
  const created: string[] = [];
  await render(
    createElement(NewFolderDialog, {
      open: true,
      onClose: () => {},
      folders,
      parent: 'Projects',
      onCreated: (folder: string) => created.push(folder),
    }),
  );
  assert.equal(document.body.querySelector('[role="tree"]'), null);
  const create = button('Create folder');
  await act(async () => {
    create.focus();
    create.click();
  });
  const name = fieldOf('Name');
  assert.ok(document.activeElement === name, 'Focus must return to Name.');
  assert.equal(name.getAttribute('aria-invalid'), 'true');
  assert.equal(name.getAttribute('aria-describedby'), `${name.id}-error`);
  assert.equal(
    document.getElementById(`${name.id}-error`)?.textContent,
    'Type a folder name.',
  );
  const inside =
    document.body.querySelector<HTMLButtonElement>('#new-folder-inside');
  assert.ok(inside);
  assert.match(inside.textContent ?? '', /Projects/);
  await act(async () => inside.click());
  assert.equal(document.body.querySelectorAll('[role="dialog"]').length, 1);
  await act(async () => row('Research').click());
  assert.equal(document.body.querySelector('[role="tree"]'), null);
  assert.equal(document.activeElement, inside);
  assert.ok(!document.body.textContent?.includes('Done'));
  await type('new-folder-name', 'Q4');
  const form = document.body.querySelector('[role="dialog"] form');
  assert.ok(form);
  await act(async () =>
    form.dispatchEvent(
      new window.Event('submit', { bubbles: true, cancelable: true }),
    ),
  );
  assert.deepEqual(created, ['Projects/Research/Q4']);
});

await test('Move dims the moved folder and its children and moves into a chosen or new folder', async () => {
  let closed = 0;
  await render(
    createElement(MoveItemsDialog, {
      open: true,
      onClose: () => {
        closed += 1;
      },
      store,
      accountId: 'account',
      workspaceId: 'workspace',
      area: { notes: folderNotes, namesInUse: [] },
      folders,
      emptyFolders: [],
      items: [{ kind: 'folder', folder: 'Projects/Launch' }],
      onFolderMoved: () => {},
    }),
  );
  assert.equal(
    document.body.querySelector('[role="dialog"] h2')?.textContent,
    'Move to folder',
  );
  assert.equal(
    document.body.querySelector('[role="dialog"] p')?.textContent,
    'Launch',
  );
  assert.equal(
    row('All notes, at the top').getAttribute('aria-disabled'),
    null,
  );
  const launch = row('Launch');
  assert.equal(launch.getAttribute('aria-disabled'), 'true');
  assert.match(launch.textContent ?? '', /this folder/);
  assert.equal(row('Projects').getAttribute('aria-selected'), 'true');
  assert.match(row('Projects').textContent ?? '', /Current folder/);
  assert.equal(button('Move').disabled, true);
  const countBefore = moves.length;
  await act(async () => button('Move').click());
  assert.equal(moves.length, countBefore);
  await act(async () => launch.click());
  assert.equal(row('Projects').getAttribute('aria-selected'), 'true');
  assert.ok(!names().some((name) => name === 'A new folder'));
  await act(async () => row('Research').click());
  assert.equal(row('Projects').getAttribute('aria-selected'), 'false');
  assert.match(row('Projects').textContent ?? '', /Current folder/);
  assert.doesNotMatch(row('Research').textContent ?? '', /Current folder/);
  assert.equal(launch.getAttribute('aria-disabled'), 'true');
  assert.match(launch.textContent ?? '', /this folder/);
  await act(async () => row('Projects').click());
  assert.equal(row('Projects').getAttribute('aria-selected'), 'true');
  assert.match(row('Projects').textContent ?? '', /Current folder/);
  assert.equal(button('Move').disabled, true);
  await act(async () => button('Move').click());
  assert.equal(moves.length, countBefore);
  await act(async () => row('Research').focus());
  await press('Enter');
  assert.equal(row('Research').getAttribute('aria-selected'), 'true');
  assert.equal(document.activeElement === row('Research'), true);
  assert.match(row('Projects').textContent ?? '', /Current folder/);
  assert.equal(button('Move').disabled, false);
  await act(async () => button('Move').click());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(moves.at(-1)?.moves, [
    { fileId: 'a', toPath: 'Projects/Research/Launch/Brief.md' },
  ]);
  assert.equal(closed, 1);
});

await test('Move into a folder that New folder here names', async () => {
  await render(
    createElement(MoveItemsDialog, {
      open: true,
      onClose: () => {},
      store,
      accountId: 'account',
      workspaceId: 'workspace',
      area: { notes: folderNotes, namesInUse: [] },
      folders,
      emptyFolders: [],
      items: [{ kind: 'note', fileId: 'e', path: 'Reading list.md' }],
      onFolderMoved: () => {},
    }),
  );
  assert.equal(
    row('All notes, at the top').getAttribute('aria-selected'),
    'true',
  );
  await act(async () => row('Daily').click());
  await act(async () => button('New folder in Daily').click());
  await type(fieldOf('Folder name').id, 'Books');
  // Enter in the name field names the folder and does not move.
  const input = fieldOf('Folder name');
  input.focus();
  const count = moves.length;
  await press('Enter');
  assert.equal(moves.length, count);
  assert.equal(row('Books').getAttribute('aria-selected'), 'true');
  await act(async () => button('Move').click());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(moves.at(-1)?.moves, [
    { fileId: 'e', toPath: 'Daily/Books/Reading list.md' },
  ]);
});

await test('folder search opens on request and narrows a large tree', async () => {
  await render(
    createElement(FolderTreePicker, {
      folders: Array.from({ length: 10 }, (_, i) => `Folder ${String(i)}`),
      selected: 'Folder 4',
      label: 'Folders',
      onSelect: () => {},
    }),
  );
  assert.equal(document.body.querySelector('input'), null);
  assert.equal(
    button('Search folders').closest('[role="treeitem"]'),
    row('All notes'),
  );
  await act(async () => button('Search folders').click());
  const search = fieldOf('Search folders');
  await type(search.id, 'Folder 4');
  assert.deepEqual(names(), ['All notes', 'Folder 4']);
  assert.equal(row('Folder 4').getAttribute('aria-selected'), 'true');
  assert.equal(search.placeholder, 'Filter folders');
  search.focus();
  await press('Escape');
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.equal(document.body.querySelector('input'), null);
  assert.equal(document.activeElement, button('Search folders'));
  assert.equal(names().length, 11);
});

await test('Move places folder search beside its title and Escape keeps the move open', async () => {
  await render(
    createElement(MoveItemsDialog, {
      open: true,
      onClose: () => {},
      store,
      accountId: 'account',
      workspaceId: 'workspace',
      area: { notes: folderNotes, namesInUse: [] },
      folders: Array.from({ length: 10 }, (_, i) => `Folder ${String(i)}`),
      emptyFolders: [],
      items: [{ kind: 'note', fileId: 'e', path: 'Reading list.md' }],
      onFolderMoved: () => {},
    }),
  );
  const search = button('Search folders');
  const heading = document.body.querySelector('[role="dialog"] h2');
  assert.ok(heading?.parentElement?.contains(search));
  assert.equal(search.closest('[role="treeitem"]'), null);
  await act(async () => search.click());
  const field = fieldOf('Search folders');
  await type(field.id, 'Folder 4');
  field.focus();
  await press('Escape');
  assert.ok(document.body.querySelector('[role="dialog"]'));
  assert.equal(document.body.querySelector('input'), null);
});

await test('touch folder filtering waits for a direct field tap', async () => {
  const points = Object.getOwnPropertyDescriptor(navigator, 'maxTouchPoints');
  Object.defineProperty(navigator, 'maxTouchPoints', {
    configurable: true,
    value: 1,
  });
  try {
    await render(
      createElement(FolderTreePicker, {
        folders: Array.from({ length: 10 }, (_, i) => `Folder ${String(i)}`),
        selected: '',
        label: 'Folders',
        onSelect: () => {},
      }),
    );
    const search = button('Search folders');
    search.focus();
    await act(async () => search.click());
    const field = fieldOf('Search folders');
    assert.notEqual(document.activeElement, field);
    assert.equal(document.activeElement, search);
    await act(async () => field.focus());
    assert.equal(document.activeElement, field);
  } finally {
    if (points === undefined)
      Reflect.deleteProperty(navigator, 'maxTouchPoints');
    else Object.defineProperty(navigator, 'maxTouchPoints', points);
  }
});

await test('eight folders have no search control', async () => {
  await render(
    createElement(FolderTreePicker, {
      folders: Array.from({ length: 8 }, (_, i) => `Folder ${String(i)}`),
      selected: '',
      label: 'Folders',
      onSelect: () => {},
    }),
  );
  assert.throws(() => button('Search folders'));
  assert.equal(document.body.querySelector('input'), null);
});

await test('the Templates folder setting chooses its folder in the tree, with no root row', async () => {
  await render(createElement(TemplateSettingsFields));
  await act(async () => button('Templates folder').click());
  assert.ok(document.body.querySelector('[role="tree"]'));
  assert.ok(!names().includes('All notes'));
  assert.equal(row('Templates').getAttribute('aria-selected'), 'true');
  const before = templateSaves.length;
  await act(async () => row('Projects').click());
  assert.equal(templateSaves.length, before);
  await act(async () => button('Done').click());
  assert.deepEqual(templateSaves.at(-1), { folder: 'Projects' });
});

await test('the Daily notes folder setting chooses its folder in the tree', async () => {
  await render(createElement(DailyNoteSettingsFields));
  await act(async () => button('Folder').click());
  assert.equal(document.body.querySelector('#daily-folder'), null);
  assert.ok(names().includes('All notes'));
  assert.equal(row('Daily').getAttribute('aria-selected'), 'true');
  await act(async () => button('Open Projects').click());
  await act(async () => row('Research').click());
  assert.equal(row('Research').getAttribute('aria-selected'), 'true');
  await act(async () => button('Done').click());
  assert.equal(dailySaves.at(-1)?.folder, 'Projects/Research');
});

await test('Name format shows the live date or its validation error in one help area', async () => {
  await render(createElement(DailyNoteSettingsFields));
  const saves = dailySaves.length;
  await act(async () => button('Name format').click());
  const field = fieldOf('Name format');
  assert.match(
    document.body.querySelector('#daily-format-hint')?.textContent ?? '',
    /Use YYYY, MM and DD for the date. Today: \d{4}-\d{2}-\d{2}/,
  );
  await type(field.id, 'DD-MM-YYYY');
  const expected = '27-10-2026';
  assert.ok(
    container
      .querySelector('#daily-format-hint')
      ?.textContent?.endsWith(expected),
  );
  await type(field.id, 'YYYY');
  assert.equal(document.body.querySelector('#daily-format-hint'), null);
  assert.match(
    document.body.querySelector('#daily-format-error')?.textContent ?? '',
    /Add a month/,
  );
  assert.equal(field.getAttribute('aria-invalid'), 'true');
  await act(async () => button('Cancel').click());
  assert.equal(dailySaves.length, saves);
});

await test('daily template selection searches only templates and supports No template', async () => {
  await render(createElement(DailyNoteSettingsFields));
  const before = dailySaves.length;
  await act(async () => button('Template').click());
  assert.ok(button('Meeting'));
  assert.throws(() => button('Reading list'));
  const search = fieldOf('Search templates');
  await type(search.id, 'missing');
  assert.match(document.body.textContent ?? '', /No matching templates/);
  assert.ok(button('No template'));
  assert.equal(dailySaves.length, before);
  await act(async () => button('Cancel').click());
  assert.equal(dailySaves.length, before);
  await act(async () => button('Template').click());
  await act(async () => button('No template').click());
  await act(async () => button('Done').click());
  assert.equal(dailySaves.length, before + 1);
});

await test('touch Daily notes template search waits for a direct field tap', async () => {
  const points = Object.getOwnPropertyDescriptor(navigator, 'maxTouchPoints');
  Object.defineProperty(navigator, 'maxTouchPoints', {
    configurable: true,
    value: 1,
  });
  try {
    await render(createElement(DailyNoteSettingsFields));
    await act(async () => button('Template').click());
    const search = fieldOf('Search templates');
    assert.equal(search.getAttribute('data-list-search'), '');
    assert.notEqual(document.activeElement, search);
    await act(async () => search.focus());
    assert.equal(document.activeElement, search);
    await act(async () => button('Cancel').click());
  } finally {
    if (points === undefined)
      Reflect.deleteProperty(navigator, 'maxTouchPoints');
    else Object.defineProperty(navigator, 'maxTouchPoints', points);
  }
});

await test('the desktop field popup stays in the dialog focus scope and Escape closes only the popup', async () => {
  const width = window.innerWidth;
  window.innerWidth = 1280;
  try {
    await render(
      createElement(NewFolderDialog, {
        open: true,
        onClose: () => {},
        folders,
        parent: 'Projects',
        onCreated: () => {},
      }),
    );
    const field =
      document.body.querySelector<HTMLButtonElement>('#new-folder-inside');
    assert.ok(field);
    await act(async () => field.click());
    const popup = document.body.querySelector('#new-folder-inside-tree');
    const dialog = document.body.querySelector('[role="dialog"]');
    const form = document.body.querySelector('form');
    assert.ok(popup && dialog && form);
    assert.ok(popup.classList.contains('fixed'));
    assert.equal(dialog.contains(popup), true);
    assert.equal(form.contains(popup), false);
    await act(async () =>
      popup.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      ),
    );
    assert.equal(document.body.querySelector('#new-folder-inside-tree'), null);
    assert.ok(document.body.querySelector('[role="dialog"]'));
    assert.equal(document.activeElement, field);
    await render(createElement('div'));
  } finally {
    window.innerWidth = width;
  }
});

after(async () => {
  await act(async () => root.unmount());
  hooks.deregister();
  for (const name of globals) {
    const original = originals.get(name);
    if (original === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, original);
  }
  if (originalAct)
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', originalAct);
  else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
  else Reflect.deleteProperty(globalThis, 'fetch');
  if (originalWindowFetch)
    Object.defineProperty(browser, 'fetch', originalWindowFetch);
  else Reflect.deleteProperty(browser, 'fetch');
  await store.close();
  await browser.happyDOM.close();
  assert.deepEqual(
    Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT'),
    originalAct,
  );
  assert.equal(unexpectedNetwork, 0);
});
