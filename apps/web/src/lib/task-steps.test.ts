import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addSteps,
  descriptionBlocks,
  setStepDone,
  setStepText,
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
  assert.deepEqual(taskSteps(description), [
    { line: 2, text: 'Book the hall', done: false },
    { line: 3, text: 'Ask for the price', done: true },
    { line: 5, text: 'Send the letters', done: true },
  ]);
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

await test('a change of a step keeps each other character', () => {
  assert.equal(
    setStepDone(description, stepAt(description, 0), true),
    description.replace('- [ ] Book', '- [x] Book'),
  );
  assert.equal(
    setStepDone(description, stepAt(description, 2), false),
    description.replace('1. [X]', '1. [ ]'),
  );
  assert.equal(
    setStepText(description, stepAt(description, 1), ' Ask\nfor $& and $1 '),
    description.replace('Ask for the price', () => 'Ask for $& and $1'),
  );
  assert.equal(
    setStepText(description, stepAt(description, 1), ' '),
    description.replace('  * [x] Ask for the price\n', ''),
  );
  const windows = '- [ ] One\r\n- [ ] Two\r\n';
  assert.equal(
    setStepDone(windows, stepAt(windows, 1), true),
    '- [ ] One\r\n- [x] Two\r\n',
  );
});

await test('a step that moved is found by its words, and one that is gone changes nothing', () => {
  const step = stepAt(description, 0);
  const newer = 'A new first line\n' + description;
  assert.equal(
    setStepDone(newer, step, true),
    newer.replace('- [ ] Book', '- [x] Book'),
  );
  const gone = '- [ ] Another step';
  assert.equal(setStepDone(gone, step, true), gone);
  assert.equal(setStepText(gone, step, ''), gone);
});

await test('new steps go after the last step, one for each line', () => {
  assert.equal(addSteps('', 'Buy milk'), '- [ ] Buy milk');
  assert.equal(addSteps('Words\n', 'One'), 'Words\n- [ ] One');
  assert.equal(
    addSteps('- [x] One\nWords', '* Two\n\n2. Three\n- [ ] Four\n5 eggs'),
    '- [x] One\n- [ ] Two\n- [ ] Three\n- [ ] Four\n- [ ] 5 eggs\nWords',
  );
  assert.equal(addSteps('Words', ' \n- '), 'Words');
});
