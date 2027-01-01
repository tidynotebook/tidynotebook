import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addSteps,
  checkStep,
  descriptionBlocks,
  stepBeside,
  stepWords,
  taskSteps,
  wordsOfStep,
  type TaskStep,
} from './task-steps.ts';
import { descriptionWords, stepCount, stepCountOf } from './task-step-count.ts';
import { matchSteps } from './task-step-match.ts';

const description = [
  'For the spring party.',
  '',
  '- [ ] Book the hall',
  '  * [x] Ask for the price',
  'Then:',
  '1. [X] Send the letters',
].join('\n');

function stepAt(text: string, index: number): TaskStep {
  const step = taskSteps(text)[index];
  assert.ok(step);
  return step;
}

await test('each Markdown check box is a step, and other lines are words', () => {
  const found = taskSteps(description);
  assert.deepEqual(
    found.map(({ line, text, done }) => ({ line, text, done })),
    [
      { line: 2, text: 'Book the hall', done: false },
      { line: 3, text: 'Ask for the price', done: true },
      { line: 5, text: 'Send the letters', done: true },
    ],
  );
  assert.deepEqual(
    descriptionBlocks(description).map((block) =>
      block.kind === 'text' ? block.text : block.steps.length,
    ),
    ['For the spring party.', 2, 'Then:', 1],
  );
  for (const words of ['[ ] no bullet', '- [] no space', '- [a] note', '-[ ]x'])
    assert.deepEqual(taskSteps(words), []);
});

await test('a row counts the same steps as the side panel, and shows the other words', () => {
  for (const text of [
    description,
    description.replaceAll('\n', '\r\n'),
    '- [ ]\n- [x]\t\n* [X] Pay [x] now\n- [ ] Not [x] yet',
    '- [ ] One\u2028two\n- [x] One\u2029two\r- [ ] three\n- [ ]\r\n- [x] \r',
    '[ ] no bullet\n- [] no space\n- [a] note\n-[ ]x\n- [ ]x',
  ]) {
    const steps = taskSteps(text);
    assert.deepEqual(stepCount(text), {
      total: steps.length,
      done: steps.filter((step) => step.done).length,
    });
  }
  assert.match(
    descriptionWords(description),
    /^For the spring party\.\s+Then:$/,
  );
  assert.equal(descriptionWords('- [ ] One\n- [x] Two'), '');
});

await test('a long line with many spaces is fast', () => {
  const long = `- [ ] ${' '.repeat(9_000)}\u2028${' '.repeat(900)}x`;
  const start = performance.now();
  stepCount(long);
  descriptionWords(long);
  descriptionBlocks(`${long}\n${' '.repeat(9_000)}x`);
  assert.ok(performance.now() - start < 200);
});

await test('a change of a step keeps each other character', () => {
  const first = stepAt(description, 0);
  const second = stepAt(description, 1);
  assert.equal(
    checkStep(description, first, true),
    description.replace('- [ ] Book', '- [x] Book'),
  );
  assert.equal(
    checkStep(description, stepAt(description, 2), false),
    description.replace('1. [X]', '1. [ ]'),
  );
  assert.equal(stepWords(' Ask\nfor $& and $1 '), 'Ask for $& and $1');
  assert.equal(
    wordsOfStep(description, second, 'Ask for $& and $1').description,
    description.replace('Ask for the price', () => 'Ask for $& and $1'),
  );
  assert.equal(
    wordsOfStep(description, second, '').description,
    description.replace('  * [x] Ask for the price\n', ''),
  );
  const windows = '- [ ] One\r\n- [ ] Two\r\n';
  const two = stepAt(windows, 1);
  assert.equal(checkStep(windows, two, true), '- [ ] One\r\n- [x] Two\r\n');
  assert.equal(
    wordsOfStep(windows, two, 'Three').description,
    '- [ ] One\r\n- [ ] Three\r\n',
  );
});

await test('the steps of a newer description are found by their words and their place', () => {
  const places = (before: string, after: string) => [
    ...matchSteps(before, after),
  ];
  const calls = 'Mon:\n- [ ] Call\nTue:\n- [ ] Call';
  assert.deepEqual(places(calls, `A new first line\n${calls}`), [
    [0, 0],
    [1, 1],
  ]);
  assert.deepEqual(places(calls, `- [ ] Call\n${calls}`), [
    [0, 1],
    [1, 2],
  ]);
  assert.deepEqual(places(calls, 'Mon:\n- [ ] Call'), [[0, 0]]);
  assert.deepEqual(places('- [ ] One', '- [x] One by Mia'), [[0, 0]]);
  assert.deepEqual(places('- [ ] One\n- [ ] Two', '- [ ] New'), []);
});

await test('new steps go after the last step and its details, one for each line', () => {
  const add = (text: string, added: string) =>
    addSteps(text, added).description;
  assert.equal(add('', 'Buy milk'), '- [ ] Buy milk');
  assert.equal(add('Words\n', 'One'), 'Words\n- [ ] One');
  assert.equal(
    add('- [x] One\nWords', '* Two\n\n2. Three\n- [x] Four\n5 eggs'),
    '- [x] One\n- [ ] Two\n- [ ] Three\n- [x] Four\n- [ ] 5 eggs\nWords',
  );
  assert.equal(
    add('- [ ] One\n  its details\nWords\n', 'Two'),
    '- [ ] One\n  its details\n- [ ] Two\nWords\n',
  );
  assert.equal(add('Words', ' \n- '), 'Words');
});

await test('a new step goes after the details of the one before it', () => {
  const start = '- [ ] One\n  its details\n- [ ] Three';
  assert.equal(
    stepBeside(start, stepAt(start, 0), 'Mine', true).description,
    '- [ ] One\n  its details\n- [x] Mine\n- [ ] Three',
  );
  assert.equal(
    stepBeside('Words\n* [ ] Three', undefined, 'Mine', false).description,
    'Words\n- [ ] Mine\n* [ ] Three',
  );
  assert.equal(
    stepBeside('Words', undefined, '1. Mine', true).description,
    'Words\n- [x] 1. Mine',
  );
});

await test('a completed date keeps its own checks', () => {
  const task = {
    occurrenceId: 'next',
    description: '- [x] A\n- [ ] B\n- [ ] C',
  };
  assert.deepEqual(stepCountOf(task), { total: 3, done: 1 });
  assert.deepEqual(stepCountOf(task, { occurrenceId: 'next' }), {
    total: 3,
    done: 1,
  });
  assert.deepEqual(
    stepCountOf(task, { occurrenceId: 'first', checkedSteps: [0, 2] }),
    { total: 3, done: 2 },
  );
  assert.deepEqual(stepCountOf(task, { occurrenceId: 'first' }), {
    total: 3,
    done: 0,
  });
});
