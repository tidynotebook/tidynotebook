import assert from 'node:assert/strict';
import test from 'node:test';
import type { Favorite } from '@tidynotebook/core';
import type { TagRename } from '@tidynotebook/api-client';
import {
  isSettledUndo,
  searchChanges,
  tagStepOf,
} from './renamed-tag-searches.ts';

const search = (query: string, name = query): Favorite => ({
  kind: 'search',
  query,
  name,
});
const changed = (list: readonly Favorite[], from = 'area', to = 'field') =>
  searchChanges(list, { from, to }).map((change) =>
    change.type === 'replace' ? change.with : null,
  );

await test('only the searches with the old tag change', () => {
  assert.deepEqual(
    changed([
      search('tag:area oven'),
      search('-tag:#Area/kitchen', 'No kitchen'),
      search('area tag:areas in:area'),
      { kind: 'folder', path: 'tag:area' },
    ]),
    [search('tag:field oven'), search('-tag:#field/kitchen', 'No kitchen')],
  );
});

await test('a name moves with its levels', () => {
  assert.deepEqual(changed([search('tag:work/plan/a')], 'work/plan', 'plan'), [
    search('tag:plan/a'),
  ]);
});

await test('a search that would be too long stays as it is', () => {
  const words = 'w'.repeat(247);
  assert.deepEqual(changed([search(`tag:area ${words}`)]), []);
  assert.equal(changed([search(`tag:area ${words}`)], 'area', 'rea').length, 1);
});

const rename = (over: Partial<TagRename>): TagRename => ({
  renameId: 'one',
  from: 'area',
  to: 'field',
  state: 'renamed',
  startedAt: '2026-12-25T04:00:00.000Z',
  undoUntil: '2027-01-01T04:00:00.000Z',
  waiting: 0,
  renamed: 3,
  kept: 0,
  undone: 0,
  notUndone: 0,
  ...over,
});
const unknown = { mine: false, tags: null };

await test('only the newest undo of the same names speaks for a saved search', () => {
  const undone = { renamed: 0, undone: 3, state: 'undone' } as const;
  const list = [
    rename({ ...undone, renameId: 'new' }),
    rename({ ...undone, renameId: 'old' }),
    rename({ ...undone, renameId: 'left', notUndone: 1 }),
  ];
  assert.deepEqual(
    list.map((one) =>
      isSettledUndo(one, list, ['area'], [search('tag:field')]),
    ),
    [false, true, false],
  );
});

await test('an old undo is settled when no note and no saved search is left', () => {
  const settled = (
    over: Partial<TagRename>,
    favourites: readonly Favorite[] = [],
  ) => {
    const one = rename({ renamed: 0, undone: 3, state: 'undone', ...over });
    return isSettledUndo(one, [one], ['area'], favourites);
  };
  assert.equal(settled({}), true);
  assert.equal(settled({}, [search('tag:area')]), true);
  assert.equal(settled({}, [search('tag:field')]), false);
  assert.equal(settled({ notUndone: 1 }), false);
  assert.equal(settled({ state: 'renamed' }), false);
  assert.equal(settled({ state: 'undoing' }), false);
});

await test('a complete rename and its undo go in opposite directions', () => {
  const done = rename({});
  assert.deepEqual(tagStepOf(done, [done], unknown), {
    from: 'area',
    to: 'field',
  });
  const undone = rename({ state: 'undone' });
  assert.deepEqual(tagStepOf(undone, [undone], { mine: true, tags: null }), {
    from: 'field',
    to: 'area',
  });
  const open = rename({ state: 'renaming' });
  assert.equal(tagStepOf(open, [open], unknown), null);
});

await test('an undo elsewhere asks only when no note has the tag', () => {
  const undone = rename({ state: 'undone' });
  const step = (tags: readonly string[] | null) =>
    tagStepOf(undone, [undone], { mine: false, tags });
  assert.equal(step(null), null);
  assert.equal(step(['area', 'field/part']), null);
  assert.notEqual(step(['area', 'fields']), null);
});

await test('a newer rename that gives the old name back ends the older one', () => {
  const older = rename({});
  const back = rename({ renameId: 'two', from: 'field', to: 'Area' });
  assert.equal(tagStepOf(older, [back, older], unknown), null);
  assert.notEqual(tagStepOf(back, [back, older], unknown), null);
  const undone = rename({ ...back, state: 'undone' });
  assert.notEqual(tagStepOf(older, [undone, older], unknown), null);
});
