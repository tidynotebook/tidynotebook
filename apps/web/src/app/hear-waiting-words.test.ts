import assert from 'node:assert/strict';
import test from 'node:test';
import type { SyncNotice } from '@tidynotebook/sync';
import { hearWhenLoaded } from './hear-waiting-words.ts';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

function openTab(failures: number) {
  const heard: string[] = [];
  let loads = 0;
  const tell = hearWhenLoaded(async () => {
    loads += 1;
    if (loads <= failures) throw new TypeError('no connection');
    return ({ kind }: SyncNotice) => void heard.push(kind);
  });
  return { heard, tell, loads: () => loads };
}

const current: SyncNotice = { kind: 'current' };
const returned: SyncNotice = { kind: 'work-returns', count: 1 };

await test('the code of the waiting words loads one time', async () => {
  const { heard, tell, loads } = openTab(0);
  tell(returned);
  tell(current);
  await settled();
  tell(current);
  await settled();
  assert.deepEqual(heard, ['work-returns', 'current', 'current']);
  assert.equal(loads(), 1);
});

await test('code that did not load comes with a later notice and misses no returned work', async () => {
  const { heard, tell, loads } = openTab(2);
  await settled();
  tell(returned);
  tell(current);
  await settled();
  assert.deepEqual(heard, []);
  tell(current);
  await settled();
  assert.deepEqual(heard, ['work-returns', 'current']);
  assert.equal(loads(), 3);
});
