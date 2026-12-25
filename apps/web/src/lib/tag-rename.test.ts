import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TagRename } from '@tidynotebook/api-client';
import {
  addPreview,
  joinText,
  newNameProblem,
  progressText,
  readAgainIn,
  reasonText,
  renameText,
  runSteps,
  undoUntilText,
  type RenameAction,
  type StepAnswer,
} from './tag-rename.ts';

const rename = (over: Partial<TagRename>): TagRename => ({
  renameId: '3b2f1c1e-5a0a-4f7e-9d5e-0f5d2f7c1a11',
  from: 'area',
  to: 'field',
  state: 'renaming',
  startedAt: '2026-12-25T04:00:00.000Z',
  undoUntil: '2027-01-01T04:00:00.000Z',
  waiting: 0,
  renamed: 0,
  kept: 0,
  undone: 0,
  notUndone: 0,
  ...over,
});

/** Runs the steps against a list of answers, and records what was asked. */
async function runWith(
  answers: readonly StepAnswer[],
  wanted: (asked: number, waited: number) => RenameAction = () => 'rename',
) {
  const asked: RenameAction[] = [];
  const waits: number[] = [];
  const problem = await runSteps({
    step: (action) => {
      asked.push(action);
      return Promise.resolve(answers[asked.length - 1] ?? { kind: 'later' });
    },
    wanted: () => wanted(asked.length, waits.length),
    show: () => {},
    wait: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  });
  return { problem, asked, waits };
}

const answer = (over: Partial<TagRename>): StepAnswer => ({
  kind: 'rename',
  rename: rename(over),
});

void test('steps go on until no note is left', async () => {
  const { problem, asked } = await runWith([
    answer({ waiting: 5 }),
    answer({ waiting: 1 }),
    answer({ state: 'renamed' }),
  ]);
  assert.equal(problem, null);
  assert.equal(asked.length, 3);
});

void test('an undo that comes during the last step of a rename still runs', async () => {
  const { problem, asked } = await runWith(
    [answer({ state: 'renamed' }), answer({ state: 'undone' })],
    (count) => (count === 0 ? 'rename' : 'undo'),
  );
  assert.equal(problem, null);
  assert.deepEqual(asked, ['rename', 'undo']);
});

void test('the steps end when another device undoes the rename', async () => {
  for (const state of ['undoing', 'undone'] as const) {
    const { problem, asked } = await runWith([
      answer({ waiting: 5 }),
      answer({ state, renamed: 3 }),
    ]);
    assert.equal(problem, null);
    assert.deepEqual(asked, ['rename', 'rename']);
  }
});

void test('a step that changed no note is followed by a rest', async () => {
  const { waits } = await runWith([
    answer({ waiting: 5 }),
    answer({ waiting: 5 }),
    answer({ waiting: 4, renamed: 1 }),
    answer({ state: 'renamed' }),
  ]);
  assert.deepEqual(waits, [1000]);
});

void test('an undo in the rest after a failure gets all its tries', async () => {
  const { problem, asked } = await runWith([], (_, waited) =>
    waited < 5 ? 'rename' : 'undo',
  );
  assert.match(problem ?? '', /connection stopped/);
  assert.deepEqual(asked, [
    ...Array<RenameAction>(5).fill('rename'),
    ...Array<RenameAction>(6).fill('undo'),
  ]);
});

void test('a refusal of the rename does not stop the undo that came meanwhile', async () => {
  const { problem, asked } = await runWith(
    [{ kind: 'refused', message: 'Full.' }, answer({ state: 'undone' })],
    (count) => (count === 0 ? 'rename' : 'undo'),
  );
  assert.equal(problem, null);
  assert.deepEqual(asked, ['rename', 'undo']);
});

void test('a rename that does not move is read less often', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 9].map(readAgainIn),
    [5000, 10_000, 20_000, 40_000, 60_000, 60_000],
  );
});

void test('only the page that sends the steps asks to stay open', () => {
  const open = rename({ waiting: 3 });
  assert.match(renameText(open, 'here'), /Keep the app open/);
  assert.equal(renameText(open, 'other'), 'Renaming #area to #field.');
  assert.match(renameText(open, 'nobody'), /is not complete/);
});

void test('a lost connection gets more time, and a success starts the count again', async () => {
  const { problem, waits } = await runWith([
    { kind: 'later' },
    { kind: 'later' },
    answer({ waiting: 1 }),
    { kind: 'later' },
    answer({ state: 'renamed' }),
  ]);
  assert.equal(problem, null);
  assert.deepEqual(waits, [1000, 2000, 1000]);
});

void test('the steps stop after many failures, and at once after a refusal', async () => {
  const lost = await runWith([]);
  assert.equal(lost.asked.length, 6);
  assert.match(lost.problem ?? '', /^The connection stopped/);
  const refused = await runWith([{ kind: 'refused', message: 'No.' }]);
  assert.deepEqual([refused.problem, refused.asked.length], ['No.', 1]);
});

void test('the progress counts the notes of the action that runs', () => {
  assert.equal(
    progressText(rename({ waiting: 4880, renamed: 117, kept: 3 })),
    '120 of 5,000 notes',
  );
  assert.equal(
    progressText(
      rename({ state: 'undoing', renamed: 7, undone: 2, notUndone: 1 }),
    ),
    '3 of 10 notes',
  );
});

void test('the text of an undo gives both numbers', () => {
  assert.equal(
    renameText(rename({ state: 'undone', undone: 46, notUndone: 2 }), 'nobody'),
    '46 notes have #area again. 2 notes were not changed back.',
  );
  assert.equal(
    renameText(rename({ state: 'undone', undone: 1 }), 'nobody'),
    '1 note has #area again.',
  );
});

void test('the last time of the undo is a day and a time on the local clock', () => {
  assert.equal(
    undoUntilText('2027-01-01T04:00:00.000Z', 'Asia/Kolkata'),
    '1 January, 09:30',
  );
});

void test('a new name must be a tag and must differ', () => {
  assert.equal(newNameProblem('area', '#field/part'), null);
  assert.equal(newNameProblem('area', 'Area'), null);
  assert.equal(newNameProblem('area', '#area'), 'Write a different name.');
  assert.match(newNameProblem('area', 'two words') ?? '', /^Use letters/);
  for (const text of ['12', '#fff', ' fff '])
    assert.match(newNameProblem('area', text) ?? '', /letter.*colour/, text);
  for (const text of ['new-', 'work_', 'work/', '-new', '#', ''])
    assert.match(newNameProblem('area', text) ?? '', /^Use letters/, text);
  assert.equal(newNameProblem('area', 'a'.repeat(100)), null);
  assert.equal(
    newNameProblem('area', `#${'a'.repeat(101)}`),
    'A tag can have 100 characters at most.',
  );
});

void test('the preview knows all notes after its first page', () => {
  const page = {
    notesToRead: 0,
    exists: false,
    notes: 9,
    places: 20,
    read: 10,
    left: 90,
    examples: [],
    exceptions: [],
    storageBytes: 5000,
    enoughStorage: false,
    nextCursor: 'more',
  };
  const first = addPreview(null, page);
  assert.deepEqual([first.all, first.complete], [100, false]);
  assert.equal(first.enoughStorage, false);
  const second = addPreview(first, {
    ...page,
    exists: true,
    read: 90,
    left: 0,
    storageBytes: null,
    enoughStorage: null,
    nextCursor: null,
  });
  assert.equal(second.enoughStorage, false);
  assert.deepEqual(
    [second.all, second.notes, second.places, second.exists, second.complete],
    [100, 18, 40, true, true],
  );
  assert.match(joinText(second, 'area', 'field') ?? '', /^#field exists/);
  assert.equal(joinText(second, 'area', 'Area'), null);
  assert.equal(joinText(second, 'area', 'area/plan'), null);
  assert.equal(joinText(first, 'area', 'field'), null);
  assert.doesNotMatch(joinText(second, 'work/plan', 'work') ?? '', /exists/);
});

void test('a note with a tag of one character in its properties says what to do', () => {
  for (const names of [
    { from: 'a', to: 'field' },
    { from: 'area', to: '本' },
    { from: '\u{20bb7}', to: 'field' },
  ])
    assert.match(reasonText('front-matter', names), /one character/);
  assert.doesNotMatch(
    reasonText('front-matter', { from: 'area', to: 'field' }),
    /one character/,
  );
});
