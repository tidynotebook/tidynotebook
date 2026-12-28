import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loadTaskParser,
  type InputRange,
  type TaskParseContext,
} from '@tidynotebook/core';
import { changedRange, withoutPriority } from './typed-priority.ts';

const parser = await loadTaskParser();
const context: TaskParseContext = {
  instant: Date.parse('2026-12-28T09:00:00Z'),
  timeZone: 'UTC',
  dateOrder: 'dmy',
  members: [],
};
const read = (line: string, plain: readonly InputRange[]) =>
  parser.parseTaskInput(line, { ...context, literal: plain }).parts;
const without = (line: string, plain: readonly InputRange[] = []) =>
  withoutPriority(line, plain, read);

await test('a priority from the menu takes the typed code out of the name', () => {
  assert.equal(without('Call the bank p1'), 'Call the bank');
  assert.equal(without('p2 Call the bank'), 'Call the bank');
  assert.equal(without('Call p3 the bank'), 'Call the bank');
  assert.equal(without('Call the bank p1 '), 'Call the bank ');
  assert.equal(without('Call the bank today p4'), 'Call the bank today');
});

await test('no second code gets its effect when the first one goes', () => {
  assert.deepEqual(
    read(without('Call p1 the bank p2'), []).filter(
      ({ kind }) => kind === 'priority',
    ),
    [],
  );
});

await test('a name with no code stays as it is', () => {
  assert.equal(without('Buy a p1x cable'), 'Buy a p1x cable');
  assert.equal(without(''), '');
});

await test('a code that the person keeps as text stays in the name', () => {
  const line = 'Read page p1 p2';
  const start = line.indexOf('p1');
  const kept = [{ start, end: start + 2 }];
  assert.equal(without(line, kept), 'Read page p1');
});

await test('a name stays when the parser is not there', () => {
  assert.equal(
    withoutPriority('Call p1', [], () => undefined),
    'Call p1',
  );
});

await test('one change of a text is the smallest range', () => {
  assert.deepEqual(changedRange('Call p1 now', 'Call now'), {
    start: 5,
    end: 8,
    words: '',
  });
  assert.deepEqual(changedRange('Call', 'Call now'), {
    start: 4,
    end: 4,
    words: ' now',
  });
  assert.deepEqual(changedRange('same', 'same'), {
    start: 4,
    end: 4,
    words: '',
  });
  assert.deepEqual(changedRange('aa', 'a'), { start: 1, end: 2, words: '' });
});
