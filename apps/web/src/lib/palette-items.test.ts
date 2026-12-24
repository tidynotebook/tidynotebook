import assert from 'node:assert/strict';
import test from 'node:test';
import { createTask } from '@tidynotebook/core';
import {
  actionIconNames,
  formatPaletteActions,
  mergeHits,
  paletteNoteLabel,
  rankActions,
  activeRowIndex,
  pickAnnouncement,
  rankChoices,
  rankNotes,
  rankTasks,
  searchContent,
  serverHits,
  shownHits,
  type PaletteAction,
  type PaletteChoice,
  type PaletteHit,
  type PaletteNote,
} from './palette-items.ts';

const notes: readonly PaletteNote[] = [
  { fileId: 'a', path: 'plans/roadmap.md', updatedAt: '2026-01-03T00:00:00Z' },
  { fileId: 'b', path: 'roadmap notes.md', updatedAt: '2026-01-05T00:00:00Z' },
  { fileId: 'c', path: 'shopping.md', updatedAt: '2026-01-04T00:00:00Z' },
];

/** One excerpt with the query word marked, as the search operations give it. */
function excerpt(
  before: string,
  word: string,
  after: string,
): readonly { readonly text: string; readonly marked: boolean }[] {
  return [
    { text: before, marked: false },
    { text: word, marked: true },
    { text: after, marked: false },
  ];
}

const hits: readonly PaletteHit[] = [
  {
    fileId: 'c',
    path: 'shopping.md',
    excerpt: excerpt('the ', 'roadmap', ' is in the fridge'),
  },
  {
    fileId: 'a',
    path: 'plans/roadmap.md',
    excerpt: excerpt('', 'roadmap', ' of the year'),
  },
];

await test('task search ranks names first and includes saved descriptions', () => {
  function task(title: string, description: string) {
    const result = createTask(
      {
        id: title,
        title,
        description,
        position: 'a',
        occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
      },
      {
        accountId: 'account',
        workspaceId: 'workspace',
        role: 'owner',
        member: () => true,
        automaticId: null,
        grantId: null,
        clientId: null,
      },
    );
    assert.equal(result.kind, 'created');
    return result.task;
  }
  const description = task('Pack the bag', 'Bring the cobalt\ncompass.');
  const title = task('Find the cobalt compass', '');
  const trashed = {
    ...task('Fix the cobalt compass', ''),
    trashedAt: '2026-01-01T00:00:00Z',
  };
  const tasks = [description, trashed, title];
  assert.deepEqual(rankTasks('  COBALT compass  ', tasks, 2), [
    { task: title, excerpt: '' },
    { task: description, excerpt: 'Bring the cobalt compass.' },
  ]);
  assert.deepEqual(
    rankTasks('compass', tasks, 1).map((match) => match.task.id),
    [title.id],
  );
  assert.deepEqual(rankTasks(' ', tasks, 2), []);
});

await test('an empty query lists the notes that changed last', () => {
  const ranked = rankNotes('', notes, [], 2);
  assert.deepEqual(
    ranked.map((match) => match.fileId),
    ['b', 'c'],
  );
  assert.equal(ranked[0]?.excerpt, null);
});

await test('a name match comes before a content match', () => {
  const ranked = rankNotes('roadmap', notes, hits, 10);
  assert.deepEqual(
    ranked.map((match) => match.fileId),
    ['a', 'b', 'c'],
  );
  assert.equal(ranked[0]?.excerpt, null);
  assert.equal(ranked[1]?.excerpt, null);
  assert.deepEqual(
    ranked[2]?.excerpt,
    excerpt('the ', 'roadmap', ' is in the fridge'),
  );
});

await test('a note that matches twice is listed once', () => {
  const ranked = rankNotes('roadmap', notes, hits, 10);
  const seen = new Set(ranked.map((match) => match.fileId));
  assert.equal(seen.size, ranked.length);
});

await test('server and local hits merge with the local one winning', () => {
  const stored = excerpt('', 'old', '');
  const drafted = excerpt('', 'new', '');
  const merged = mergeHits(
    [{ fileId: 'a', path: 'a.md', excerpt: stored }],
    [{ fileId: 'a', path: 'a.md', excerpt: drafted }],
  );
  assert.deepEqual(merged, [{ fileId: 'a', path: 'a.md', excerpt: drafted }]);
});

await test('a content match keeps the rank of the search that gave it', () => {
  const ranked = rankNotes('roadmap', [], hits, 10);
  assert.deepEqual(
    ranked.map((match) => match.fileId),
    ['c', 'a'],
  );
});

await test('the later answer of the server moves no row of the device', () => {
  const device = [
    { fileId: 'x', path: 'x.md', excerpt: [] },
    { fileId: 'y', path: 'y.md', excerpt: [] },
  ];
  const server = [
    { fileId: 'z', path: 'z.md', excerpt: [] },
    { fileId: 'y', path: 'y.md', excerpt: [] },
  ];
  assert.deepEqual(
    mergeHits(server, device).map((hit) => hit.fileId),
    ['x', 'y', 'z'],
  );
});

await test('the server adds only the notes that a complete device lacks', () => {
  const hit = (fileId: string, revisionId: string) => ({
    fileId,
    path: `${fileId}.md`,
    excerpt: [],
    revisionId,
  });
  const server = [hit('held', 'r1'), hit('newer', 'r2'), hit('away', 'r1')];
  const holds = new Map([
    ['held', 'r1'],
    ['newer', 'r1'],
  ]);
  const ids = (complete: boolean) =>
    serverHits(server, { complete, holds }).map(({ fileId }) => fileId);
  assert.deepEqual(ids(true), ['newer', 'away']);
  assert.deepEqual(ids(false), ['held', 'newer', 'away']);
  assert.equal(serverHits(server, null), server);
});

await test('the words of a name match in any order and without accents', () => {
  const list = [
    { fileId: 'a', path: 'Trip to Málaga.md', updatedAt: '2026-01-01' },
    { fileId: 'b', path: 'Malaga.md', updatedAt: '2026-01-01' },
  ];
  assert.deepEqual(
    rankNotes('malaga trip', list, [], 5).map((match) => match.fileId),
    ['a'],
  );
  assert.deepEqual(
    rankNotes('malaga', list, [], 5).map((match) => match.fileId),
    ['b', 'a'],
  );
});

const actions: readonly PaletteAction[] = [
  { id: 'new', label: 'New note', icon: 'new-note', run: () => {} },
  {
    id: 'theme',
    label: 'Toggle theme',
    keywords: 'dark light',
    icon: 'theme-light',
    run: () => {},
  },
  { id: 'trash', label: 'Go to Trash', icon: 'trash', run: () => {} },
];

await test('an empty query keeps every action', () => {
  assert.equal(rankActions('', actions).length, 3);
});

await test('an action is found by its label and by its keywords', () => {
  assert.deepEqual(
    rankActions('dark', actions).map((action) => action.id),
    ['theme'],
  );
  assert.deepEqual(
    rankActions('trash', actions).map((action) => action.id),
    ['trash'],
  );
  assert.deepEqual(rankActions('nothing here', actions), []);
});

await test('every action names one glyph of the one list', () => {
  // The type holds this for the application, and this holds it for the list
  // itself: a name that no action can write is a glyph nobody draws, and a
  // name written twice is one action with two marks.
  for (const action of actions)
    assert.ok(
      actionIconNames.includes(action.icon),
      `${action.id} names no glyph`,
    );
  assert.equal(new Set(actionIconNames).size, actionIconNames.length);
  for (const name of actionIconNames)
    assert.match(name, /^[a-z]+(?:-[a-z]+)*$/);
});

await test('a ranked action keeps the glyph it named', () => {
  const ranked = rankActions('dark', actions);
  assert.deepEqual(
    ranked.map((action) => action.icon),
    ['theme-light'],
  );
});

const choices: readonly PaletteChoice[] = [
  { id: 'g', label: 'Groceries', detail: null },
  { id: 'm', label: 'Meeting', detail: 'Work' },
  { id: 'w', label: 'Weekly groceries', detail: 'Home' },
  { id: 'h', label: 'Habits', detail: 'Home' },
];

await test('an empty query keeps every choice in the order of the caller', () => {
  assert.deepEqual(rankChoices('', choices), choices);
  assert.deepEqual(rankChoices('   ', choices), choices);
});

await test('a choice whose name matches earlier comes first', () => {
  assert.deepEqual(
    rankChoices('groc', choices).map((choice) => choice.id),
    ['g', 'w'],
  );
  assert.deepEqual(
    rankChoices('MEET', choices).map((choice) => choice.id),
    ['m'],
  );
  assert.deepEqual(rankChoices('nothing here', choices), []);
});

await test('a choice whose folder alone matches follows the name matches', () => {
  // `Home` names no choice, so both choices in that folder answer, and a
  // choice is never listed twice when its name and its folder both match.
  assert.deepEqual(
    rankChoices('home', choices).map((choice) => choice.id),
    ['w', 'h'],
  );
  assert.deepEqual(
    rankChoices('work', choices).map((choice) => choice.id),
    ['m'],
  );
});

await test('an action that opens a step names its choices and no run', () => {
  const pick: PaletteAction = {
    id: 'insert-template',
    label: 'Insert from template',
    icon: 'template',
    pick: {
      placeholder: 'Search templates',
      choices: () => ({ status: 'ready', choices, notice: null }),
      empty: { title: 'No templates', description: '', action: null },
      noMatch: 'No template matches that.',
      choose: () => {},
    },
  };
  assert.equal(pick.run, undefined);
  assert.deepEqual(
    rankActions('template', [...actions, pick]).map((action) => action.id),
    ['insert-template'],
  );
});

await test('a step announces its name and what it lists now', () => {
  const pick = {
    placeholder: 'Search templates',
    choices: () => ({ status: 'ready' as const, choices, notice: null }),
    empty: {
      title: 'No templates',
      description: 'Add a note to the folder Templates.',
      action: null,
    },
    noMatch: 'No template matches that.',
    choose: (): void => {},
  };
  const label = 'Insert from template';
  const ready = { status: 'ready' as const, choices, notice: null };
  assert.equal(
    pickAnnouncement(label, pick, ready, 4),
    'Insert from template. 4 results.',
  );
  assert.equal(
    pickAnnouncement(label, pick, ready, 1),
    'Insert from template. 1 result.',
  );
  assert.equal(
    pickAnnouncement(label, pick, ready, 0),
    'Insert from template. No template matches that.',
  );
  assert.equal(
    pickAnnouncement(label, pick, { ...ready, choices: [] }, 0),
    'Insert from template. No templates. Add a note to the folder Templates.',
  );
  assert.equal(
    pickAnnouncement(label, pick, { status: 'loading', label: 'Loading.' }, 0),
    'Insert from template. Loading.',
  );
  assert.equal(
    pickAnnouncement(
      label,
      pick,
      { status: 'unavailable', message: 'Connect and try again.' },
      0,
    ),
    'Insert from template. Connect and try again.',
  );
  assert.equal(
    pickAnnouncement(label, pick, { ...ready, notice: 'Partial.' }, 2),
    'Insert from template. 2 results. Partial.',
  );
});

await test('the marked row is always a row of the list', () => {
  assert.equal(activeRowIndex(0, 3), 0);
  assert.equal(activeRowIndex(2, 3), 2);
  // A pointer over a row of a longer list leaves its place past the end of
  // the list that the next keystroke makes.
  assert.equal(activeRowIndex(7, 1), 0);
  assert.equal(activeRowIndex(-1, 2), 0);
  assert.equal(activeRowIndex(4, 0), -1);
});

await test('an unselected suggestion does not become the default action', () => {
  assert.equal(activeRowIndex(-1, 1, -1), -1);
  assert.equal(activeRowIndex(0, 1, -1), 0);
  // A suggestion above the notes leaves the mark on the first note.
  assert.equal(activeRowIndex(-1, 3, 1), 1);
});

await test('a note row names the note once and its folder once', () => {
  // The defect this covers: a row showed the whole path as its title and the
  // folder again at its end, so a result read `Work/Plan ... Work`.
  assert.deepEqual(paletteNoteLabel('Work/Plan.md'), {
    name: 'Plan',
    folder: 'Work',
  });
  assert.deepEqual(paletteNoteLabel('Work/2026/Plan.md'), {
    name: 'Plan',
    folder: 'Work/2026',
  });
  assert.deepEqual(paletteNoteLabel('Plan.md'), { name: 'Plan', folder: null });
  // Two notes of one name read apart by their folder.
  assert.notDeepEqual(
    paletteNoteLabel('Work/Plan.md'),
    paletteNoteLabel('Home/Plan.md'),
  );
});

await test('the format rows become palette rows that run their own tool', () => {
  // The shell read these rows when a render built its list, so the palette
  // offered the tools of an earlier caret. The palette now reads them when
  // it opens, through this mapping.
  const ran: string[] = [];
  const actions = formatPaletteActions(
    [
      {
        id: 'format-bold',
        action: 'bold',
        label: 'Bold',
        keywords: 'format markdown',
        icon: 'bold',
        keys: undefined,
      },
    ],
    (action) => {
      ran.push(action);
    },
  );
  assert.deepEqual(
    actions.map((action) => action.id),
    ['format-bold'],
  );
  actions[0]?.run?.();
  assert.deepEqual(ran, ['bold']);
});

await test('the hits of the server stay when the search of this device fails', async () => {
  // The search of this device loads its module when it runs. A module that
  // did not arrive failed the joined search, and the palette showed no hit
  // of the server either.
  const hit: PaletteHit = {
    fileId: 'a',
    path: 'plans/roadmap.md',
    excerpt: [{ text: 'roadmap', marked: true }],
  };
  const found = await searchContent(
    () => Promise.reject(new Error('Importing a module script failed.')),
    () => Promise.resolve([hit]),
  );
  assert.deepEqual(found, { hits: [hit], offline: false });
  // A server that does not answer keeps the hits of this device.
  const local = await searchContent(
    () => Promise.resolve([hit]),
    () => Promise.reject(new Error('Failed to fetch')),
  );
  assert.deepEqual(local, { hits: [hit], offline: true });
  // An offline browser asks only this device.
  assert.deepEqual(await searchContent(() => Promise.resolve([]), null), {
    hits: [],
    offline: true,
  });
});

await test('a newer device answer replaces the early device hits before the server hits', () => {
  const hit = (fileId: string): PaletteHit => ({
    fileId,
    path: `${fileId}.md`,
    excerpt: excerpt('', fileId, ''),
  });
  const early = Array.from({ length: 12 }, (_, index) =>
    hit(`early-${String(index)}`),
  );
  const server = [hit('server')];
  const first = mergeHits(server, early);
  const known = new Set([...early, hit('best')].map((match) => match.fileId));
  assert.deepEqual(shownHits(first, null, server, known), first);
  // The full answer ranks a note that the early answer skipped first, and
  // finds only one of the early notes.
  const full = [hit('best'), hit('early-0')];
  assert.deepEqual(
    shownHits(first, full, server, known).map((match) => match.fileId),
    ['best', 'early-0', 'server'],
  );
});

await test('a newer device answer shows before the server answers', () => {
  // The first device answer had no hit, so nothing showed early, and the
  // server is still on its way when the warm up finds a hit.
  const found: PaletteHit = {
    fileId: 'warm',
    path: 'warm.md',
    excerpt: excerpt('', 'warm', ''),
  };
  const known = new Set(['warm']);
  assert.deepEqual(shownHits([], null, [], known), []);
  assert.deepEqual(shownHits([], [found], [], known), [found]);
});

await test('a device hit shows once the note list holds its note', () => {
  const fresh: PaletteHit = {
    fileId: 'new',
    path: 'new.md',
    excerpt: excerpt('', 'new', ''),
  };
  const server: PaletteHit = {
    fileId: 'synced-elsewhere',
    path: 'synced.md',
    excerpt: excerpt('', 'new', ''),
  };
  // A new note reached the device search before the list, and the server
  // names a note that this list does not hold yet.
  assert.deepEqual(shownHits([fresh, server], null, [server], new Set()), [
    server,
  ]);
  assert.deepEqual(
    shownHits([fresh, server], null, [server], new Set(['new'])),
    [fresh, server],
  );
});
