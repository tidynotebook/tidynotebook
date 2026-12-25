import assert from 'node:assert/strict';
import test from 'node:test';
import { keyedDescription } from './task-step-keys.ts';

const steps = (...words: string[]) =>
  words.map((word) => `- [ ] ${word}`).join('\n');
const known = keyedDescription(steps('One', 'Two', 'Three'));

await test('a step keeps its key when the steps around it change', () => {
  const keys = (...words: string[]) =>
    keyedDescription(steps(...words), known).keys.map(({ key }) => key);
  assert.deepEqual(keys('One', 'Two', 'Three'), [0, 1, 2]);
  assert.deepEqual(keys('One', 'Two by Mia', 'Three'), [0, 1, 2]);
  assert.deepEqual(keys('New', 'One', 'Two', 'Three'), [3, 0, 1, 2]);
  assert.deepEqual(keys('One', 'Three'), [0, 2]);
  assert.deepEqual(keys('New', 'More', 'Two', 'Newer'), [3, 4, 1, 2]);
  assert.deepEqual(keys('Two', 'One', 'Three'), [1, 0, 2]);
  assert.deepEqual(keys('Three', 'One', 'Two'), [2, 0, 1]);
});

await test('a list of steps keeps its key while it has one of its steps', () => {
  const lists = (description: string) =>
    keyedDescription(description, known).blocks.flatMap((block) =>
      block.kind === 'steps' ? block.key : [],
    );
  assert.deepEqual(lists(steps('Two', 'Three')), ['steps 0']);
  assert.deepEqual(lists(steps('New', 'One', 'Two', 'Three')), ['steps 0']);
  assert.deepEqual(lists('Words\n' + steps('One', 'Two', 'Three')), [
    'steps 0',
  ]);
  assert.deepEqual(lists(`${steps('One')}\nWords\n${steps('Two', 'Three')}`), [
    'steps 0',
    'steps 1',
  ]);
});
