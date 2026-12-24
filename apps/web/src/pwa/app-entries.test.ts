import assert from 'node:assert/strict';
import test from 'node:test';
import { queryValue } from '../lib/address-query.ts';
import {
  appShortcuts,
  startActionMember,
  startActionOf,
  startActions,
} from './app-entries.ts';
import { isTextFile } from './text-files.ts';

await test('each start action has one shortcut that the application answers', () => {
  const started = appShortcuts.flatMap(({ url }) => {
    const search = url.slice(url.indexOf('?'));
    return startActionOf(queryValue(search, startActionMember)) ?? [];
  });
  assert.deepEqual([...started].sort(), [...startActions].sort());
  assert.equal(startActionOf('delete-all'), null);
});

await test('a text file is known by its ending or its type', () => {
  assert.ok(isTextFile({ name: 'A.MD', type: '' }));
  assert.ok(isTextFile({ name: 'note', type: 'text/plain;charset=utf-8' }));
  assert.ok(!isTextFile({ name: 'a.png', type: 'image/png' }));
  assert.ok(!isTextFile({ name: 'a.html', type: 'text/html' }));
});
