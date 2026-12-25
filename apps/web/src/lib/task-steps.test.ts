import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addSteps,
  descriptionBlocks,
  setStepDone,
  setStepWords,
  taskSteps,
  type TaskStep,
} from './task-steps.ts';
import { descriptionWords, stepCount } from './task-step-count.ts';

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
    setStepDone(description, first, true).description,
    description.replace('- [ ] Book', '- [x] Book'),
  );
  assert.equal(
    setStepDone(description, stepAt(description, 2), false).description,
    description.replace('1. [X]', '1. [ ]'),
  );
  assert.equal(
    setStepWords(description, second, ' Ask\nfor $& and $1 ').description,
    description.replace('Ask for the price', () => 'Ask for $& and $1'),
  );
  assert.equal(
    setStepWords(description, second, ' ').description,
    description.replace('  * [x] Ask for the price\n', ''),
  );
  const windows = '- [ ] One\r\n- [ ] Two\r\n';
  const two = stepAt(windows, 1);
  assert.equal(
    setStepDone(windows, two, true).description,
    '- [ ] One\r\n- [x] Two\r\n',
  );
  assert.equal(
    setStepWords(windows, two, 'Three').description,
    '- [ ] One\r\n- [ ] Three\r\n',
  );
});

await test('a step that moved is found by its words, and one that is gone changes nothing', () => {
  const step = stepAt(description, 0);
  const newer = 'A new first line\n' + description;
  assert.equal(
    setStepDone(newer, step, true).description,
    newer.replace('- [ ] Book', '- [x] Book'),
  );
  const gone = '- [ ] Another step';
  const checked = setStepDone(gone, step, true);
  assert.equal(checked.description, gone);
  assert.match(checked.message ?? '', /^The step "Book the hall" changed/);
  assert.deepEqual(setStepWords(gone, step, ''), {
    description: gone,
    message: undefined,
  });
});

await test('of two steps with the same words, the pressed one changes', () => {
  const calls = 'Mon:\n- [ ] Call\nTue:\n- [ ] Call';
  const tuesday = stepAt(calls, 1);
  const newer = 'A new first line\n' + calls;
  assert.equal(
    setStepWords(newer, tuesday, 'Call Bob').description,
    'A new first line\nMon:\n- [ ] Call\nTue:\n- [ ] Call Bob',
  );
  assert.equal(
    setStepDone(newer, tuesday, true).description,
    'A new first line\nMon:\n- [ ] Call\nTue:\n- [x] Call',
  );
  const added = `- [ ] Call\n${calls}`;
  assert.equal(
    setStepDone(added, tuesday, true).description,
    '- [ ] Call\nMon:\n- [ ] Call\nTue:\n- [x] Call',
  );
  const monday = 'Mon:\n- [ ] Call';
  assert.equal(setStepDone(monday, tuesday, true).description, monday);
  assert.equal(setStepWords(monday, tuesday, '').description, monday);
});

await test('a changed step can change again by its new words', () => {
  const start = '- [ ] Call\n- [ ] One';
  const changed = setStepWords(start, stepAt(start, 1), 'Call');
  assert.ok(changed.step);
  assert.equal(
    setStepWords(changed.description, changed.step, 'Call Bob').description,
    '- [ ] Call\n- [ ] Call Bob',
  );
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

await test('words for a step that is gone go to its place', () => {
  const step = stepAt('- [ ] One\n- [x] Two\n- [ ] Three', 1);
  assert.equal(
    setStepWords('- [ ] One\n  its details\n- [ ] Three', step, 'Mine')
      .description,
    '- [ ] One\n  its details\n- [x] Mine\n- [ ] Three',
  );
  assert.equal(
    setStepWords(
      'Words\n* [ ] Three',
      stepAt('- [x] Two\n- [ ] Three', 0),
      'Mine',
    ).description,
    'Words\n- [x] Mine\n* [ ] Three',
  );
  assert.equal(
    setStepWords('Words', step, '1. Mine').description,
    'Words\n- [x] 1. Mine',
  );
});
