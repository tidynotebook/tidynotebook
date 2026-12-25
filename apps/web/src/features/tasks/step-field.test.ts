import assert from 'node:assert/strict';
import test from 'node:test';
import { taskSteps, type StepChange } from '../../lib/task-steps.ts';
import { createStepField, type ChangeDescription } from './step-field.ts';

/** A list of steps on this device, with the field of its first step. */
function setUp(first: string) {
  let description = first;
  let index = 0;
  let full = false;
  const shown: (string | undefined)[] = [];
  const messages: string[] = [];
  const failed: (string | undefined)[] = [];
  const change: ChangeDescription = async (edit, words) => {
    await new Promise((resolve) => setImmediate(resolve));
    if (full) {
      failed.push(words);
      return null;
    }
    const changed: StepChange = edit(description);
    description = changed.description;
    if (changed.message) messages.push(changed.message);
    return changed;
  };
  const stepNow = () => {
    const step = taskSteps(description)[index];
    assert.ok(step);
    return step;
  };
  const field = createStepField(stepNow(), (words) => shown.push(words));
  field.update(stepNow(), change);
  return {
    field,
    messages,
    failed,
    typed: () => shown.at(-1),
    read: () => description,
    fill: (value: boolean) => {
      full = value;
    },
    /** The page shows the newest description. */
    render: () => field.update(stepNow(), change),
    /** Another device writes the description, and the page shows it. */
    sync: (next: string, at = 0) => {
      description = next;
      index = at;
      field.update(stepNow(), change);
    },
  };
}

/** Settles when a save runs and did not end. */
const started = () => new Promise<void>((resolve) => queueMicrotask(resolve));

await test('the words that a person types during a save are saved after it', async () => {
  const { field, read, typed, messages } = setUp('- [ ] One\n- [ ] Two');
  field.type('One and');
  const first = field.leave();
  await started();
  field.type('One and more');
  await first;
  assert.equal(typed(), 'One and more');
  await field.leave();
  await field.leave();
  assert.equal(read(), '- [ ] One and more\n- [ ] Two');
  assert.equal(typed(), undefined);
  assert.deepEqual(messages, []);
});

await test('a check mark waits for the save of the words', async () => {
  const { field, read, messages } = setUp('- [ ] One');
  field.type('One changed');
  await Promise.all([field.leave(), field.press()]);
  assert.equal(read(), '- [x] One changed');
  await Promise.all([field.press(), field.press(), field.press()]);
  assert.equal(read(), '- [ ] One changed');
  assert.deepEqual(messages, []);
});

await test('words for a step that another device changed become a new step', async () => {
  const { field, read, sync, typed, messages, render } = setUp(
    '- [ ] One\n- [ ] Two',
  );
  field.type('Mine');
  sync('- [ ] One by Mia\n  a detail\n- [ ] Two');
  sync('- [ ] One by Mia, call first\n  a detail\n- [ ] Two');
  await field.leave();
  await field.leave();
  const both =
    '- [ ] One by Mia, call first\n  a detail\n- [ ] Mine\n- [ ] Two';
  assert.equal(read(), both);
  assert.equal(typed(), undefined);
  assert.deepEqual(messages, [
    'The step "One" changed or is gone. Your words are now a new step: "Mine"',
  ]);
  render();
  await field.press();
  assert.equal(read(), both.replace('- [ ] One', '- [x] One'));
});

await test('the same words of another device make no new step', async () => {
  const { field, read, sync, messages } = setUp('- [ ] One');
  field.type('Two');
  sync('- [x] Two');
  await field.leave();
  assert.equal(read(), '- [x] Two');
  assert.deepEqual(messages, []);
});

await test('an empty field removes only the step that the person saw', async () => {
  const { field, read, sync, messages } = setUp('- [ ] One\n- [ ] Two');
  field.type('');
  sync('- [ ] One by Mia\n- [ ] Two');
  await field.leave();
  assert.equal(read(), '- [ ] One by Mia\n- [ ] Two');
  assert.deepEqual(messages, [
    'The step "One" changed or is gone, so it was not removed.',
  ]);
  field.type('');
  await field.leave();
  assert.equal(read(), '- [ ] Two');
});

await test('words for a step that this person removed just before are kept', async () => {
  const { field, read, messages } = setUp('- [ ] One\n- [ ] Two');
  field.type('');
  const removed = field.leave();
  await started();
  field.type('One');
  await removed;
  await field.leave();
  assert.equal(read(), '- [ ] One\n- [ ] Two');
  assert.deepEqual(messages, []);
});

await test('a save that fails keeps the words for the next one', async () => {
  const { field, read, fill, typed, failed } = setUp('- [ ] One');
  field.type('More');
  fill(true);
  await field.leave();
  assert.equal(typed(), 'More');
  assert.deepEqual(failed, ['More']);
  fill(false);
  await field.leave();
  assert.equal(read(), '- [ ] More');
  assert.equal(typed(), undefined);
});

await test('Escape takes back only words that are not saved', async () => {
  const { field, read, typed } = setUp('- [ ] One');
  assert.equal(field.cancel(), false);
  field.type('Two');
  assert.equal(field.cancel(), true);
  assert.equal(typed(), undefined);
  await field.leave();
  assert.equal(read(), '- [ ] One');
});
