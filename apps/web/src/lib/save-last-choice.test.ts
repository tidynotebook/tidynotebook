import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveLastChoice } from './save-last-choice.ts';

async function savesOf(
  presses: readonly (readonly boolean[])[],
  works = true,
): Promise<readonly boolean[]> {
  const saves: boolean[] = [];
  let choice = true;
  await saveLastChoice(
    () => choice,
    async (value) => {
      await Promise.resolve();
      for (const press of presses[saves.length] ?? []) choice = press;
      saves.push(value);
      return works;
    },
  );
  return saves;
}

await test('one choice is saved one time', async () => {
  assert.deepEqual(await savesOf([]), [true]);
});

await test('a choice during a save is saved after it', async () => {
  assert.deepEqual(await savesOf([[false]]), [true, false]);
  assert.deepEqual(await savesOf([[false], [true]]), [true, false, true]);
});

await test('two choices that end on the first one need no new save', async () => {
  assert.deepEqual(await savesOf([[false, true]]), [true]);
});

await test('no save follows one that failed', async () => {
  assert.deepEqual(await savesOf([[false]], false), [true]);
});
