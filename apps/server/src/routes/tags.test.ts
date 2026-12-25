import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { RequestContractError } from '../plugins/problem.ts';
import { readPathCursor, writePathCursor } from './path-cursor.ts';
import { readTagCursor, taggedNotePrefix, tagListPrefix } from './tags.ts';

await test('the two tag lists refuse the cursor of each other', () => {
  const workspaceId = randomUUID();
  const list = tagListPrefix(workspaceId);
  const place = { path: 'Home/Bread.md', fileId: randomUUID() };
  for (const key of ['recipe', 'tags', 'a.b']) {
    const notes = taggedNotePrefix(workspaceId, key);
    const cursor = writePathCursor(notes, place);
    assert.deepEqual(readPathCursor(notes, cursor, 'wrong'), place);
    assert.throws(() => readTagCursor(list, cursor), RequestContractError);
    assert.throws(
      () => readPathCursor(notes, `${list}recipe`, 'wrong'),
      RequestContractError,
    );
  }
  assert.equal(readTagCursor(list, `${list}recipe%2Fdinner`), 'recipe/dinner');
});
