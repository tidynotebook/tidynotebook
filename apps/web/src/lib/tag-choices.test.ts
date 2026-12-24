import assert from 'node:assert/strict';
import test from 'node:test';
import { createTagChoices, tagChoicesMs } from './tag-choices.ts';

await test('a list of tags serves until it is old, and then reads behind the use', async () => {
  let time = 0;
  let reads = 0;
  const choices = createTagChoices(
    () =>
      Promise.resolve({
        choices: [{ name: `read ${String((reads += 1))}`, notes: 1 }],
        complete: true,
      }),
    () => time,
  );
  const names = async (): Promise<readonly string[]> =>
    (await choices()).map(({ name }) => name);
  assert.deepEqual(await Promise.all([names(), names()]), [
    ['read 1'],
    ['read 1'],
  ]);
  time = tagChoicesMs - 1;
  assert.deepEqual(await names(), ['read 1']);
  assert.equal(reads, 1);
  time = tagChoicesMs;
  assert.deepEqual(await names(), ['read 1']);
  assert.deepEqual(await names(), ['read 2']);
  assert.equal(reads, 2);
});

await test('a read that fails offers nothing, and the next use tries again', async () => {
  let isBroken = true;
  const choices = createTagChoices(() =>
    isBroken
      ? Promise.reject(new Error('no search'))
      : Promise.resolve({
          choices: [{ name: 'garden', notes: 2 }],
          complete: true,
        }),
  );
  assert.deepEqual(await choices(), []);
  isBroken = false;
  assert.deepEqual(await choices(), [{ name: 'garden', notes: 2 }]);
});

await test('a list that lacks notes is read again at the next use', async () => {
  const answers = [
    { choices: [], complete: false },
    { choices: [{ name: 'garden', notes: 2 }], complete: true },
  ];
  const choices = createTagChoices(() =>
    Promise.resolve(answers.shift() ?? { choices: [], complete: false }),
  );
  assert.deepEqual(await choices(), []);
  assert.deepEqual(await choices(), [{ name: 'garden', notes: 2 }]);
  assert.deepEqual(await choices(), [{ name: 'garden', notes: 2 }]);
});
