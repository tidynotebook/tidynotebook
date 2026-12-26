import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveMenuPath, startsGroup } from './menu-groups.ts';
import { menuSheetKeyIndex, readMenuSheet } from './menu-sheet-navigation.ts';

const starts = (
  items: readonly { readonly group?: string | undefined }[],
): readonly boolean[] => items.map((_, index) => startsGroup(items, index));

await test('a menu that names no group draws no line', () => {
  assert.deepEqual(starts([{}, {}, {}]), [false, false, false]);
});

await test('a line comes before the first row of each later group', () => {
  assert.deepEqual(
    starts([
      { group: 'name' },
      { group: 'name' },
      { group: 'created' },
      { group: 'created' },
      { group: 'updated' },
      { group: 'updated' },
    ]),
    [false, false, true, false, true, false],
  );
});

await test('the first row never takes a line', () => {
  assert.equal(startsGroup([{ group: 'a' }], 0), false);
});

await test('a row with no group next to a group row is a group of its own', () => {
  assert.deepEqual(starts([{ group: 'a' }, {}, { group: 'a' }]), [
    false,
    true,
    true,
  ]);
});

await test('an index outside the list starts no group', () => {
  assert.equal(startsGroup([{ group: 'a' }, { group: 'b' }], 2), false);
  assert.equal(startsGroup([{ group: 'a' }, { group: 'b' }], -1), false);
});

await test('an open submenu reflects the current options after an update', () => {
  type Option = {
    readonly id: string;
    readonly disabled?: boolean;
    readonly submenu?: readonly Option[];
  };
  const options = (disabled: boolean): readonly Option[] => [
    { id: 'invite', submenu: [{ id: 'accept', disabled }] },
  ];
  const path = ['invite'];
  assert.equal(
    resolveMenuPath(options(true), path)?.submenu?.submenu?.[0]?.disabled,
    true,
  );
  assert.equal(
    resolveMenuPath(options(false), path)?.submenu?.submenu?.[0]?.disabled,
    false,
  );
  assert.equal(resolveMenuPath([], path), null);
});

await test('a removed submenu resets the path and requests focus on the first available row', () => {
  const navigation = { path: ['invite'], focus: null };
  const items = [{ id: 'personal' }];
  assert.deepEqual(readMenuSheet(items, navigation), {
    navigation: { path: [], focus: '' },
    submenu: undefined,
  });
  type Option = { readonly id: string; readonly submenu?: readonly Option[] };
  const opened: readonly Option[] = [
    { id: 'invite', submenu: [{ id: 'accept' }] },
  ];
  assert.equal(readMenuSheet(opened, navigation).navigation, navigation);
});

await test('sheet navigation crosses the body and pinned rows in both directions', () => {
  const rows = ['first', 'second', 'pinned'];
  assert.equal(rows[menuSheetKeyIndex('ArrowDown', 1, rows.length)], 'pinned');
  assert.equal(rows[menuSheetKeyIndex('ArrowUp', 2, rows.length)], 'second');
  assert.equal(rows[menuSheetKeyIndex('Home', 2, rows.length)], 'first');
  assert.equal(rows[menuSheetKeyIndex('End', 0, rows.length)], 'pinned');
  assert.equal(rows[menuSheetKeyIndex('ArrowDown', 2, rows.length)], 'first');
  assert.equal(menuSheetKeyIndex('Tab', 0, rows.length), -1);
  assert.equal(menuSheetKeyIndex('End', -1, 0), -1);
});
