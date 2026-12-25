import assert from 'node:assert/strict';
import test from 'node:test';
import { openTab, openTabLockName, updateChannelName } from './open-tab.ts';

const names = async (): Promise<readonly (string | undefined)[]> =>
  ((await navigator.locks.query()).held ?? []).map((lock) => lock.name);

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

await test('a tab holds its lock from the start until it leaves', async () => {
  const tab = openTab();
  await settled();
  assert.deepEqual(await names(), [openTabLockName]);
  tab.leave();
  await settled();
  assert.deepEqual(await names(), []);
  tab.hold();
  tab.hold();
  await settled();
  assert.deepEqual(await names(), [openTabLockName]);
  tab.close();
  await settled();
  assert.deepEqual(await names(), []);
});

await test('a message that comes before the listener is heard in its order', async () => {
  const tab = openTab(null);
  const other = new BroadcastChannel(updateChannelName);
  const heard: string[] = [];
  other.postMessage('close');
  other.postMessage('settled');
  await settled();
  const stop = tab.listen((data) => heard.push(String(data)));
  assert.deepEqual(heard, ['close', 'settled']);
  other.postMessage('close again');
  await settled();
  assert.deepEqual(heard, ['close', 'settled', 'close again']);
  stop();
  other.postMessage('between');
  await settled();
  tab.listen((data) => heard.push(String(data)));
  assert.deepEqual(heard, ['close', 'settled', 'close again', 'between']);
  tab.close();
  other.close();
});
