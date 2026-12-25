import assert from 'node:assert/strict';
import test from 'node:test';
import { keyedDescription } from '../../lib/task-step-keys.ts';
import type { StepChange } from '../../lib/task-steps.ts';
import {
  createStepField,
  type ChangeDescription,
  type StepField,
} from './step-field.ts';

/** A panel with a field for each step, as `task-steps.tsx` keeps them. */
function setUp(first: string) {
  let description = first;
  let page = keyedDescription(first);
  let full = false;
  /** How long a save takes. */
  let turns = 1;
  let last = Promise.resolve();
  let message: string | undefined;
  const failed: (string | undefined)[] = [];
  const typed = new Map<number, string | undefined>();
  const fields = new Map<number, StepField>();
  const save: ChangeDescription = async (edit, { words, told } = {}) => {
    const turn = last.then(async () => {
      for (let index = 0; index < turns; index += 1)
        await new Promise((resolve) => setImmediate(resolve));
    });
    last = turn;
    await turn;
    if (full) {
      failed.push(words);
      return null;
    }
    const changed: StepChange = edit(description);
    description = changed.description;
    message = changed.message ?? told;
    return changed;
  };
  const shown = () =>
    page.blocks.flatMap((block) => (block.kind === 'steps' ? block.steps : []));
  /** The page shows the newest description. */
  function render() {
    page = keyedDescription(description, page);
    for (const { key, step } of shown()) {
      const field =
        fields.get(key) ??
        createStepField(step, (words) => typed.set(key, words));
      fields.set(key, field);
      field.update(step, save);
    }
    for (const [key, field] of fields)
      if (!shown().some((item) => item.key === key)) {
        fields.delete(key);
        void field.leave();
      }
  }
  render();
  const fieldAt = (index: number) => {
    const key = shown()[index]?.key ?? -1;
    const field = fields.get(key);
    assert.ok(field);
    return { field, typed: () => typed.get(key) };
  };
  return {
    ...fieldAt(0),
    fieldAt,
    failed,
    message: () => message,
    read: () => description,
    render,
    set: (next: { full?: boolean; turns?: number }) => {
      full = next.full ?? full;
      turns = next.turns ?? turns;
    },
    /** Another device writes the description, and the page shows it. */
    sync: (next: string) => {
      description = next;
      render();
    },
  };
}

/** Settles when a save runs and did not end. */
const started = () => new Promise<void>((resolve) => queueMicrotask(resolve));

await test('the words that a person types during a save are saved after it', async () => {
  const { field, read, typed, message } = setUp('- [ ] One\n- [ ] Two');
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
  assert.equal(message(), undefined);
});

await test('a check mark waits for the save of the words', async () => {
  const { field, read, message } = setUp('- [ ] One');
  field.type('One changed');
  await Promise.all([field.leave(), field.press()]);
  assert.equal(read(), '- [x] One changed');
  await Promise.all([field.press(), field.press(), field.press()]);
  assert.equal(read(), '- [ ] One changed');
  assert.equal(message(), undefined);
});

await test('words for a step that another device changed become a new step', async () => {
  const { field, read, sync, typed, message, render } = setUp(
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
  assert.equal(
    message(),
    'The step "One" changed or is gone. Your words are now a new step: "Mine"',
  );
  render();
  await field.press();
  assert.equal(read(), both.replace('- [ ] One', '- [x] One'));
});

await test('the same words of another device make no new step', async () => {
  const { field, read, sync, message } = setUp('- [ ] One');
  field.type('Two');
  sync('- [x] Two');
  await field.leave();
  assert.equal(read(), '- [x] Two');
  assert.equal(message(), undefined);
});

await test('an empty field removes only the step that the person saw', async () => {
  const { field, read, sync, message } = setUp('- [ ] One\n- [ ] Two');
  field.type('');
  sync('- [ ] One by Mia\n- [ ] Two');
  await field.leave();
  assert.equal(read(), '- [ ] One by Mia\n- [ ] Two');
  assert.equal(
    message(),
    'The step "One" changed or is gone, so it was not removed.',
  );
  field.type('');
  await field.leave();
  assert.equal(read(), '- [ ] Two');
});

await test('words for a step that this person removed just before are kept', async () => {
  const { field, read, message } = setUp('- [ ] One\n- [ ] Two');
  field.type('');
  const removed = field.leave();
  await started();
  field.type('One');
  await removed;
  await field.leave();
  assert.equal(read(), '- [ ] One\n- [ ] Two');
  assert.equal(message(), undefined);
});

await test('a save that fails keeps the words for the next one', async () => {
  const { field, read, set, typed, failed } = setUp('- [ ] One');
  field.type('More');
  set({ full: true });
  await field.leave();
  assert.equal(typed(), 'More');
  assert.deepEqual(failed, ['More']);
  set({ full: false });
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

const calls = '- [ ] Call\n- [ ] Call';

/** Which step gets the typed words, and which one the check mark after them. */
for (const { name, start, at = 0, words, other, read, message } of [
  {
    name: 'no other change',
    start: '- [ ] One\n- [ ] Two',
    words: 'Mine',
    read: '- [x] Mine\n- [ ] Two',
  },
  {
    name: 'a step that another device changed',
    start: '- [ ] One\n- [ ] Two',
    words: 'Mine',
    other: '- [ ] One by Mia\n- [ ] Two',
    read: '- [ ] One by Mia\n- [x] Mine\n- [ ] Two',
    message:
      'The step "One" changed or is gone. Your words are now a new step: "Mine"',
  },
  {
    name: 'a step that another device moved',
    start: '- [ ] One\n- [ ] Two',
    words: 'Mine',
    other: '- [ ] Two\n- [ ] One',
    read: '- [ ] Two\n- [x] Mine',
  },
  {
    name: 'the same words on another device',
    start: '- [ ] One\n- [ ] Two',
    words: 'Mine',
    other: '- [ ] Mine\n- [ ] Two',
    read: '- [x] Mine\n- [ ] Two',
  },
  {
    name: 'equal words, and a third step with them',
    start: calls,
    at: 1,
    words: 'Call Bob',
    other: `${calls}\n- [ ] Call`,
    read: '- [ ] Call\n- [x] Call Bob\n- [ ] Call',
  },
  {
    name: 'equal words, and other words in the first one',
    start: calls,
    at: 1,
    words: 'Call Bob',
    other: '- [ ] Call Ann\n- [ ] Call',
    read: '- [ ] Call Ann\n- [x] Call Bob',
  },
  {
    name: 'its old words again, and a change of another device',
    start: '- [ ] One',
    words: 'One',
    other: '- [ ] One by Mia',
    read: '- [ ] One by Mia',
    message: 'The step "One" changed or is gone, so nothing was saved.',
  },
  {
    name: 'an empty field',
    start: '- [ ]\n- [ ] One\n- [ ]',
    at: 1,
    words: '',
    read: '- [ ]\n- [ ]',
  },
  {
    name: 'an empty field for a step that another device changed',
    start: '- [ ] One\n- [ ]',
    words: '',
    other: '- [ ] One by Mia\n- [ ]',
    read: '- [ ] One by Mia\n- [ ]',
    message: 'The step "One" changed or is gone, so it was not removed.',
  },
  {
    name: 'words for a step with no words that another device changed',
    start: '- [ ]',
    words: 'Mine',
    other: '- [ ] By Mia',
    read: '- [ ] By Mia\n- [x] Mine',
    message:
      'A step with no words changed or is gone. Your words are now a new step: "Mine"',
  },
])
  await test(`words and a check mark at once: ${name}`, async () => {
    const page = setUp(start);
    const { field, typed } = page.fieldAt(at);
    field.type(words);
    if (other !== undefined) page.sync(other);
    void field.leave();
    await field.press();
    assert.equal(page.read(), read);
    assert.equal(page.message(), message);
    assert.equal(typed(), undefined);
  });

await test('a check mark of a step that another device removed goes to the typed words', async () => {
  const { field, sync, read, message } = setUp('- [ ] One\n- [ ] Two');
  field.type('Mine');
  const pressed = field.press();
  sync('- [ ] Two');
  await pressed;
  assert.equal(read(), '- [x] Mine\n- [ ] Two');
  assert.match(message() ?? '', /Your words are now a new step: "Mine"$/);
});

await test('two steps with the same words change at once', async () => {
  const quick = setUp(calls);
  const [first, second] = [quick.fieldAt(0).field, quick.fieldAt(1).field];
  first.type('Call A');
  await Promise.all([first.leave(), second.press()]);
  assert.equal(quick.read(), '- [ ] Call A\n- [x] Call');
  assert.equal(quick.message(), undefined);

  const slow = setUp(calls);
  slow.set({ turns: 20 });
  const [ann, bob] = [slow.fieldAt(0).field, slow.fieldAt(1).field];
  ann.type('Call Ann');
  const saved = ann.leave();
  bob.type('Call Bob');
  await Promise.all([saved, bob.leave()]);
  assert.equal(slow.read(), '- [ ] Call Ann\n- [ ] Call Bob');
  assert.equal(slow.message(), undefined);
});

await test('a check mark does not go to a step that changed after the press', async () => {
  const { field, sync, read, message } = setUp('- [ ] One');
  const pressed = field.press();
  sync('- [ ] One by Mia');
  await pressed;
  assert.equal(read(), '- [ ] One by Mia');
  assert.match(message() ?? '', /so nothing was saved\.$/);
});

await test('a check mark waits until its words are saved', async () => {
  const { field, set, read, typed } = setUp('- [ ] One');
  field.type('More');
  set({ full: true });
  await field.leave();
  await field.press();
  assert.equal(read(), '- [ ] One');
  assert.equal(typed(), 'More');
  set({ full: false });
  await field.press();
  assert.equal(read(), '- [x] More');
});
