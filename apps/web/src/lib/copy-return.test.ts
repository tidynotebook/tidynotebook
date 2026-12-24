import assert from 'node:assert/strict';
import test from 'node:test';
import { createCopyReturn } from './copy-return.ts';

function openTab() {
  const log: string[] = [];
  const write = (entry: string) => () => void log.push(entry);
  return {
    log,
    tab: createCopyReturn({
      check: { read: write('read'), restart: write('check') },
      hold: { restart: write('hold') },
      requestSync: write('sync'),
      requestPull: write('pull'),
      now: () => 1000,
    }),
  };
}

await test('a return after a long time checks the copy and can hold its input', () => {
  const { log, tab } = openTab();
  tab.afterLong();
  assert.deepEqual(log, ['check', 'hold', 'sync', 'pull']);
  tab.visibility(true);
  tab.focused();
  assert.equal(log.length, 4, 'the other events of the return ask nothing');
});

await test('a short return asks for one pass and checks nothing', () => {
  const { log, tab } = openTab();
  tab.visibility(true);
  tab.focused();
  assert.deepEqual(log, ['sync']);
});

await test('a page that hides reads the time that its return starts from', () => {
  const { log, tab } = openTab();
  tab.visibility(false);
  assert.deepEqual(log, ['read']);
});
