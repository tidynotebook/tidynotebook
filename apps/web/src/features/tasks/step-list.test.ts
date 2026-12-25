import assert from 'node:assert/strict';
import test from 'node:test';
import type { StepChange } from '../../lib/task-steps.ts';
import {
  createStepList,
  type ChangeDescription,
  type TypedSteps,
} from './step-list.ts';

/** A panel with a list of steps, as `task-steps.tsx` keeps it. */
function setUp(first: string) {
  let description = first;
  let full = false;
  /** How long a save takes. */
  let turns = 1;
  let message: string | undefined;
  const failed: (string | undefined)[] = [];
  let kept: TypedSteps = { steps: [], added: [] };
  const list = createStepList(first, (typed) => {
    kept = typed;
  });
  const save: ChangeDescription = async (edit, { words, told } = {}) => {
    for (let index = 0; index < turns; index += 1)
      await new Promise((resolve) => setImmediate(resolve));
    if (full) {
      failed.push(words);
      return null;
    }
    const changed: StepChange = edit(description);
    description = changed.description;
    message = changed.message ?? told;
    return changed;
  };
  const rows = () =>
    list.view().flatMap((block) => (block.kind === 'steps' ? block.steps : []));
  const rowOf = (id: number) => rows().find((row) => row.id === id);
  let mounted = new Set(rows().map(({ id }) => id));
  list.subscribe(() => {
    const now = new Set(rows().map(({ id }) => id));
    const gone = [...mounted].filter((id) => !now.has(id));
    mounted = now;
    for (const id of gone) void list.leave(id);
  });
  /** The page shows the newest description. */
  const render = () => list.update(description, save);
  render();
  const fieldAt = (index: number) => {
    const id = rows()[index]?.id ?? -1;
    assert.ok(rowOf(id));
    const field = {
      type: (words: string) => list.type(id, words),
      cancel: () => list.cancel(id),
      leave: () => list.leave(id),
      press: () => list.press(id),
    };
    return { field, id, typed: () => rowOf(id)?.typed };
  };
  return {
    ...fieldAt(0),
    fieldAt,
    list,
    failed,
    /** The words on the screen, with the ones that are not saved. */
    shown: () => rows().map(({ typed, text }) => typed ?? text),
    message: () => message,
    /** The words that this device holds for a page that starts later. */
    kept: () => kept,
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
  assert.equal(read(), both.replace('- [ ] Mine', '- [x] Mine'));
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
    name: 'a step that another device checked off',
    start: '- [ ] One\n- [ ] Two',
    words: 'Mine',
    other: '- [x] One\n- [ ] Two',
    read: '- [ ] Mine\n- [ ] Two',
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

await test('typed words keep the check mark of another device', async () => {
  const { field, sync, read, message } = setUp('- [ ] One\n- [ ] Two');
  field.type('Mine');
  sync('- [x] One\n- [ ] Two');
  await field.leave();
  assert.equal(read(), '- [x] Mine\n- [ ] Two');
  sync('- [ ] Mine\n- [ ] Two');
  field.type('Mine too');
  sync('- [x] By Mia\n- [ ] Two');
  await field.leave();
  assert.equal(read(), '- [x] By Mia\n- [ ] Mine too\n- [ ] Two');
  assert.match(message() ?? '', /Your words are now a new step/);
});

await test('typed words for a step that another device removed stay in their place', async () => {
  const page = setUp('- [ ] One\n- [ ] Two\n- [ ] Three');
  const { field } = page.fieldAt(1);
  field.type('Mine');
  page.sync('- [ ] One\n- [ ] Three');
  await field.leave();
  page.render();
  assert.equal(page.read(), '- [ ] One\n- [ ] Mine\n- [ ] Three');
  assert.match(page.message() ?? '', /Your words are now a new step/);
});

await test('a press after the save of the words goes to these words', async () => {
  const page = setUp('- [ ] One\n- [ ] Two');
  const { field } = page;
  field.type('Mine');
  page.sync('- [ ] One by Mia\n- [ ] Two');
  page.list.hold();
  await field.leave();
  page.render();
  assert.deepEqual(page.shown(), ['Mine', 'Two']);
  await field.press();
  page.render();
  page.list.release();
  assert.equal(page.read(), '- [ ] One by Mia\n- [x] Mine\n- [ ] Two');
  assert.deepEqual(page.shown(), ['One by Mia', 'Mine', 'Two']);
});

await test('a message stays until the person starts another action', async () => {
  const page = setUp('- [ ] One\n- [ ] Two');
  const two = page.fieldAt(1).field;
  page.field.type('Mine');
  page.sync('- [ ] One by Mia\n- [ ] Two');
  page.list.hold();
  await page.field.leave();
  await two.press();
  page.list.release();
  assert.match(page.message() ?? '', /Your words are now a new step/);
  page.list.hold();
  await two.press();
  assert.equal(page.message(), undefined);
});

await test('the rows stay in their places while a pointer is down', async () => {
  const page = setUp('- [ ] One\n- [ ] Two\n- [ ] Three');
  const two = page.fieldAt(1);
  page.field.type('');
  page.list.hold();
  await page.field.leave();
  page.render();
  assert.deepEqual(page.shown(), ['', 'Two', 'Three']);
  assert.equal(page.fieldAt(1).id, two.id);
  const pressed = two.field.press();
  page.list.release();
  assert.deepEqual(page.shown(), ['Two', 'Three']);
  await pressed;
  assert.equal(page.read(), '- [x] Two\n- [ ] Three');
});

await test('the field stays with its step after equal ones change', async () => {
  const page = setUp('- [ ] Call\n- [ ] Call\n- [ ] Pay');
  const [first, second] = [page.fieldAt(0), page.fieldAt(1)];
  first.field.type('');
  const removed = first.field.leave();
  second.field.type('Call B');
  await removed;
  page.render();
  assert.equal(page.fieldAt(0).id, second.id);
  assert.deepEqual(page.shown(), ['Call B', 'Pay']);
  second.field.type('Call Bob today');
  await second.field.leave();
  page.render();
  assert.equal(page.read(), '- [ ] Call Bob today\n- [ ] Pay');
  assert.equal(page.message(), undefined);
});

await test('the check mark goes to the equal step that the person pressed', async () => {
  const page = setUp('- [ ] Call\n- [ ] Call\n- [ ] Call');
  page.field.type('');
  const second = page.fieldAt(1).field;
  await Promise.all([page.field.leave(), second.press()]);
  assert.equal(page.read(), '- [x] Call\n- [ ] Call');
});

await test('an older description of this person does not take back the newer words', async () => {
  const page = setUp('- [ ] One\n- [ ] Two');
  page.field.type('One and');
  await page.field.leave();
  const older = page.read();
  page.field.type('One and more');
  await page.field.leave();
  page.list.update(older, undefined);
  page.render();
  assert.deepEqual(page.shown(), ['One and more', 'Two']);
  await page.field.press();
  assert.equal(page.read(), '- [x] One and more\n- [ ] Two');
  assert.equal(page.message(), undefined);
});

await test('new steps get their own place and take no ID of another one', async () => {
  const page = setUp('Words\n- [ ] One\n  a detail\nMore words');
  const { id } = page;
  assert.equal(await page.list.add('- [x] Two\nThree'), true);
  page.render();
  assert.equal(
    page.read(),
    'Words\n- [ ] One\n  a detail\n- [x] Two\n- [ ] Three\nMore words',
  );
  assert.equal(page.fieldAt(0).id, id);
  assert.equal(new Set([0, 1, 2].map((at) => page.fieldAt(at).id)).size, 3);
  page.set({ full: true });
  assert.equal(await page.list.add('Four'), false);
});

await test('a step keeps its ID when the steps around it change', () => {
  const steps = (...words: string[]) =>
    words.map((word) => `- [ ] ${word}`).join('\n');
  const ids = (...words: string[]) => {
    const page = setUp(steps('One', 'Two', 'Three'));
    page.sync(steps(...words));
    return words.map((_, at) => page.fieldAt(at).id);
  };
  assert.deepEqual(ids('One', 'Two by Mia', 'Three'), [0, 1, 2]);
  assert.deepEqual(ids('New', 'One', 'Two', 'Three'), [3, 0, 1, 2]);
  assert.deepEqual(ids('One', 'Three'), [0, 2]);
  assert.deepEqual(ids('New', 'More', 'Two', 'Newer'), [3, 4, 1, 2]);
  assert.deepEqual(ids('Three', 'One', 'Two'), [2, 0, 1]);
});

await test('a list of steps keeps its key while it has one of its steps', () => {
  const lists = (description: string) => {
    const page = setUp('- [ ] One\n- [ ] Two\n- [ ] Three');
    page.sync(description);
    return page.list
      .view()
      .flatMap((block) => (block.kind === 'steps' ? block.key : []));
  };
  assert.deepEqual(lists('- [ ] Two\n- [ ] Three'), ['steps 0']);
  assert.deepEqual(lists('Words\n- [ ] New\n- [ ] One'), ['steps 0']);
  assert.deepEqual(lists('- [ ] One\nWords\n- [ ] Two\n- [ ] Three'), [
    'steps 0',
    'steps 1',
  ]);
});

await test('open words are saved when the page takes the save away', async () => {
  const page = setUp('- [ ] One\n- [ ] Two');
  page.set({ turns: 3 });
  page.fieldAt(0).field.type('One and more');
  page.fieldAt(1).field.type('Two and more');
  const kept = page.list.keep('Three\nFour');
  page.list.update('- [ ] One\n- [ ] Two', undefined);
  void page.fieldAt(0).field.leave();
  assert.equal(await kept, true);
  assert.deepEqual(page.shown(), ['One', 'Two']);
  assert.equal(
    page.read(),
    '- [ ] One and more\n- [ ] Two and more\n- [ ] Three\n- [ ] Four',
  );
  assert.equal(await page.list.keep('Five'), true);
  assert.equal(page.read().includes('Five'), false);
});

await test('open words that cannot be saved stay typed', async () => {
  const page = setUp('- [ ] One');
  page.set({ full: true });
  page.field.type('One and more');
  assert.equal(await page.list.keep('Two'), false);
  assert.equal(page.typed(), 'One and more');
  assert.deepEqual(page.failed, ['One and more', 'Two']);
  page.set({ full: false });
  assert.equal(await page.list.keep(''), true);
  assert.equal(page.read(), '- [ ] One and more');
});

await test('the device holds typed words until their save ends', async () => {
  const page = setUp('- [ ] One');
  page.field.type('One and more');
  page.list.typeNew('Two');
  assert.deepEqual(page.kept(), {
    steps: [{ text: 'One', words: 'One and more', nth: 0, of: 1 }],
    added: [{ text: 'Two' }],
  });
  const leaves = page.field.leave();
  const adds = page.list.add('Two');
  assert.equal(page.kept().steps.length, 1);
  assert.equal(page.kept().added.length, 1);
  await Promise.all([leaves, adds]);
  assert.deepEqual(page.kept(), { steps: [], added: [] });
  assert.equal(page.read(), '- [ ] One and more\n- [ ] Two');
});

await test('Escape also forgets the words of this device', () => {
  const page = setUp('- [ ] One');
  page.field.type('One and more');
  page.field.cancel();
  assert.deepEqual(page.kept().steps, []);
});

await test('the next page saves the words that the last one could not', async () => {
  const page = setUp('- [ ] One\n- [ ] Two');
  const failed = await page.list.restore({
    steps: [
      { text: 'Two', words: 'Two and more' },
      { text: 'Gone', words: 'Gone and more' },
    ],
    added: [{ text: 'Three', known: 0 }],
  });
  assert.equal(failed, '');
  assert.equal(
    page.read(),
    '- [ ] One\n- [ ] Two and more\n- [ ] Three\n- [ ] Gone and more',
  );
  assert.deepEqual(page.kept(), { steps: [], added: [] });
});

await test('a new step that was saved just before the page ended comes one time', async () => {
  const page = setUp('- [ ] One\n- [ ] Two');
  await page.list.restore({ steps: [], added: [{ text: 'Two', known: 0 }] });
  assert.equal(page.read(), '- [ ] One\n- [ ] Two');
  await page.list.restore({ steps: [], added: [{ text: 'Two', known: 1 }] });
  assert.equal(page.read(), '- [ ] One\n- [ ] Two\n- [ ] Two');
});

await test('words that fail again go to the field of a new step', async () => {
  const page = setUp('- [ ] One');
  page.set({ full: true });
  const failed = await page.list.restore({
    steps: [],
    added: [{ text: 'Two', known: 0 }],
  });
  assert.equal(failed, 'Two');
  assert.deepEqual(page.kept().added, [{ text: 'Two', known: 0 }]);
});

/** The list that the next page of the person restores. */
async function onNextPage(first: string, type: (page: Page) => void) {
  const page = setUp(first);
  type(page);
  const next = setUp(first);
  assert.equal(await next.list.restore(page.kept()), '');
  await next.list.keep('');
  return next.read();
}
type Page = ReturnType<typeof setUp>;

await test('words go back to the equal step that the person changed', async () => {
  const two = '- [ ] Call\n- [ ] Call';
  assert.equal(
    await onNextPage(two, (page) => page.fieldAt(1).field.type('Call Bob')),
    '- [ ] Call\n- [ ] Call Bob',
  );
  assert.equal(
    await onNextPage(two, (page) => {
      page.fieldAt(1).field.type('Call Bob');
      page.fieldAt(0).field.type('Call Ann');
    }),
    '- [ ] Call Ann\n- [ ] Call Bob',
  );
});

await test('words of equal steps come one time when one of them was saved', async () => {
  const page = setUp('- [ ] Call\n- [ ] Call\n- [ ] Call');
  page.fieldAt(0).field.type('Call Ann');
  page.fieldAt(1).field.type('Call Bob');
  page.fieldAt(2).field.type('Call Cleo');
  const next = setUp('- [ ] Call Ann\n- [ ] Call\n- [ ] Call');
  await next.list.restore(page.kept());
  await next.list.keep('');
  assert.equal(next.read(), '- [ ] Call Ann\n- [ ] Call Bob\n- [ ] Call Cleo');
});

await test('a new step with the words of another one is not lost', async () => {
  assert.equal(
    await onNextPage('- [ ] Milk', (page) => {
      for (const text of ['M', 'Mi', 'Mil', 'Milk']) page.list.typeNew(text);
    }),
    '- [ ] Milk\n- [ ] Milk',
  );
});
