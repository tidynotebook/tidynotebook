import assert from 'node:assert/strict';
import test from 'node:test';
import type { NoteScreenActions } from '../features/editor/note-actions-context.ts';
import { rankActions } from '../lib/palette-ranking.ts';
import { paletteActions, type PaletteFrame } from './palette-actions.ts';
import { actionRowsOf, markOf } from './use-palette-rows.ts';

const calls: string[] = [];
const call =
  (name: string) =>
  (value = '') => {
    calls.push(`${name} ${value}`.trim());
  };

const frame: PaletteFrame = {
  workspaceId: 'w',
  taskList: undefined,
  readOnly: false,
  administrator: false,
  mayPublish: true,
  folder: '',
  phone: false,
  sidePanel: false,
  themeIcon: 'theme-system',
  note: null,
  favourite: false,
  days: { previous: null, next: null },
  otherWorkspaces: [],
  templates: { status: 'loading' },
  notes: { notes: [], loading: false, complete: true },
  commands: {
    current: {
      go: call('go'),
      newNote: call('newNote'),
      newFolder: call('newFolder'),
      openToday: call('openToday'),
      toggleFavourite: call('toggleFavourite'),
      toggleSidePanel: call('toggleSidePanel'),
      toggleSidebar: call('toggleSidebar'),
      cycleTheme: call('cycleTheme'),
      openShortcuts: call('openShortcuts'),
      openSettings: call('openSettings'),
      moveNote: () => calls.push('moveNote'),
    },
  },
};

const note: NoteScreenActions = {
  fileId: 'f',
  headingLinkAction: {
    id: 'heading-link',
    label: 'Copy a link',
    keywords: '',
    icon: 'move',
    run: () => {},
  },
  deleteAndLeave: null,
  moveToFolder: null,
  duplicate: null,
  makeTask: null,
  attachImage: null,
  exportMarkdown: null,
  exportHtml: () => {},
  share: null,
  printNote: () => {},
  copyMarkdown: null,
  publish: null,
  format: null,
  formatRows: () => [],
  blockRows: () => [],
  fold: () => {},
  insertTemplate: null,
};

const idsOf = (change: Partial<PaletteFrame>) =>
  paletteActions({ ...frame, ...change }).map(({ id }) => id);

await test('a viewer gets no action that writes', () => {
  assert.deepEqual(idsOf({ readOnly: true }), [
    'filter-notes',
    'toggle-sidebar',
    'toggle-theme',
    'shortcuts',
    'trash',
    'published-links',
    'settings',
  ]);
  assert.deepEqual(idsOf({}).slice(0, 4), [
    'add-task',
    'new-note',
    'new-folder',
    'today',
  ]);
});

await test('focus mode is an action of an open note', () => {
  assert.equal(idsOf({}).includes('toggle-focus-mode'), false);
  assert.equal(idsOf({ note }).includes('toggle-focus-mode'), true);
});

await test('a phone has no key to list and no sidebar to collapse', () => {
  const ids = idsOf({ phone: true, sidePanel: true });
  assert.equal(ids.includes('toggle-sidebar'), false);
  assert.equal(ids.includes('shortcuts'), false);
  assert.equal(ids.includes('toggle-side-region'), true);
});

await test('a note gives only the actions that it offers', () => {
  const none = idsOf({});
  assert.deepEqual(
    idsOf({ note }).filter((id) => !none.includes(id)),
    [
      'fold-section',
      'fold-all',
      'fold-open',
      'toggle-focus-mode',
      'history',
      'favourite-note',
      'heading-link',
      'export-note-html',
      'print-note',
    ],
  );
  assert.equal(
    idsOf({ note: { ...note, publish: () => {} } }).includes('publish-note'),
    true,
  );
});

await test('a daily note opens the daily notes around it', () => {
  const run = (days: PaletteFrame['days']) => {
    calls.length = 0;
    for (const { id, run } of paletteActions({ ...frame, note, days }))
      if (id === 'previous-day' || id === 'next-day') run?.();
    return [...calls];
  };
  assert.deepEqual(run({ previous: 'a', next: 'b' }), [
    'go /w/w/notes/a',
    'go /w/w/notes/b',
  ]);
  assert.deepEqual(run({ previous: 'a', next: null }), ['go /w/w/notes/a']);
  assert.deepEqual(run({ previous: null, next: null }), []);
});

await test('an action runs the command that the frame has at that moment', () => {
  const commands = { current: frame.commands.current };
  const actions = paletteActions({ ...frame, folder: 'plans', commands });
  commands.current = { ...commands.current, newNote: call('newest') };
  calls.length = 0;
  for (const { id, run } of actions) if (id === 'new-note') run?.();
  assert.deepEqual(calls, ['newest plans']);
});

await test('Enter runs no guessed action and no move to Trash by itself', () => {
  const actions = paletteActions({
    ...frame,
    note: { ...note, deleteAndLeave: () => {}, moveToFolder: () => {} },
  });
  const listed = (query: string) => actionRowsOf(rankActions(query, actions));
  for (const query of ['remote', 'removed', 'delegate', 'deplete', 'moved']) {
    const rows = listed(query);
    assert.equal(markOf(rows, null), -1, query);
    assert.ok(!rows.some(({ id }) => id.endsWith('move-note-to-trash')), query);
  }
  assert.equal(listed('moved')[0]?.id, 'palette-action-move-note');
  const remove = listed('remove');
  assert.equal(remove[0]?.id, 'palette-action-move-note-to-trash');
  assert.equal(markOf(remove, null), -1);
  assert.equal(markOf(remove, remove[0].id), 0);
  assert.equal(markOf(listed('new note'), null), 0);
});

await test('the row of Published links is for a person who can publish', () => {
  const has = (mayPublish: boolean) =>
    paletteActions({ ...frame, mayPublish }).some(
      ({ id }) => id === 'published-links',
    );
  assert.deepEqual([has(true), has(false)], [true, false]);
});

await test('a person finds the export with its words of before', () => {
  const actions = paletteActions({
    ...frame,
    note: { ...note, exportMarkdown: () => {} },
  });
  for (const [query, id] of [
    ['Export this note as Markdown', 'palette-action-export-note'],
    ['Export this note as HTML', 'palette-action-export-note-html'],
    ['export note', 'palette-action-export-note'],
  ] as const)
    assert.equal(actionRowsOf(rankActions(query, actions))[0]?.id, id, query);
});
