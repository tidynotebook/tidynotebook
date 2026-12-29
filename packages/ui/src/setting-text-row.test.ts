/** A text of Settings is a field at all times, which saves in its place. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { SettingTextRow } from './setting-text-row.tsx';

const window = new Window();
Object.assign(globalThis, {
  window,
  document: window.document,
  Event: window.Event,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  matchMedia: () => ({ matches: false }),
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.assign(window, { matchMedia });
const { createRoot } = await import('react-dom/client');

const settled = () => new Promise((resolve) => setImmediate(resolve));

/** A row with the name Ada, whose server answers when the test says so. */
async function open(t: TestContext) {
  const place = document.createElement('div');
  document.body.append(place);
  const root = createRoot(place);
  const sent: string[] = [];
  const lost: string[] = [];
  const answers: ((failure: string) => void)[] = [];
  const show = (value: string) =>
    act(async () => {
      root.render(
        createElement(SettingTextRow, {
          id: 'name',
          label: 'Name',
          value,
          problemOf: (text) =>
            ({ '': 'Enter a name.', wrong: 'Wrong.' })[text] ?? '',
          onSave: (text) => {
            sent.push(text);
            const { promise, resolve } = Promise.withResolvers<string>();
            answers.push(resolve);
            return promise;
          },
          onLost: (text) => lost.push(text),
        }),
      );
      await settled();
    });
  await show('Ada');
  const leave = () =>
    act(async () => {
      root.render(null);
      await settled();
    });
  t.after(async () => {
    await leave();
    place.remove();
  });
  const field = place.querySelector('input');
  const form = place.querySelector('form');
  assert.ok(field && form);
  const does = (event: Event) =>
    act(async () => {
      (event.type === 'submit' ? form : field).dispatchEvent(event);
      await settled();
    });
  return {
    field,
    form,
    sent,
    lost,
    show,
    leave,
    type: (text: string) => {
      Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set?.call(field, text);
      return does(new Event('input', { bubbles: true }));
    },
    enter: () => does(new Event('submit', { bubbles: true, cancelable: true })),
    blur: () => does(new Event('focusout', { bubbles: true })),
    escape: () =>
      does(
        Object.assign(new Event('keydown', { bubbles: true }), {
          key: 'Escape',
        }),
      ),
    answer: (failure = '') =>
      act(async () => {
        answers.shift()?.(failure);
        await settled();
      }),
    note: () => place.querySelector('[id$="-hint"]')?.textContent ?? '',
    error: () => place.querySelector('[role="alert"]')?.textContent ?? '',
  };
}

for (const way of ['enter', 'blur'] as const)
  await test(`a changed text saves one time with ${way}`, async (t) => {
    const row = await open(t);
    await row.type(' Ada Lovelace ');
    await row[way]();
    await row.blur();
    assert.deepEqual(row.sent, ['Ada Lovelace']);
    assert.equal(row.note(), 'Saving');
    await row.show('Ada Lovelace');
    await row.answer();
    assert.equal(row.note(), 'Saved');
    assert.equal(row.field.value, 'Ada Lovelace');
  });

await test('a text that did not change sends nothing', async (t) => {
  const row = await open(t);
  await row.enter();
  await row.type('Ada ');
  await row.blur();
  assert.deepEqual(row.sent, []);
  assert.equal(row.field.value, 'Ada');
});

await test('a wrong text stays with its error, and Escape brings the value back', async (t) => {
  const row = await open(t);
  assert.equal(row.form.hasAttribute('data-dialog-escape'), false);
  await row.type(' ');
  await row.blur();
  assert.deepEqual(row.sent, []);
  assert.equal(row.error(), 'Enter a name.');
  assert.equal(row.form.dataset.dialogEscape, 'local');
  await row.escape();
  assert.equal(row.field.value, 'Ada');
  assert.equal(row.error(), '');
  assert.equal(row.form.hasAttribute('data-dialog-escape'), false);
});

for (const [text, failure, error] of [
  ['', '', 'Enter a name.'],
  ['Grace', 'The server had a problem.', 'The server had a problem.'],
] as const)
  await test(`an error after the field lost the focus does not take it back: ${error}`, async (t) => {
    const row = await open(t);
    row.field.focus();
    await row.type(text);
    await act(async () => {
      row.field.blur();
      await settled();
    });
    await row.answer(failure);
    assert.equal(row.error(), error);
    assert.ok(document.activeElement === document.body);
  });

await test('Enter on a phone takes the keyboard away, and a wrong text keeps it', async (t) => {
  t.mock.method(window, 'matchMedia', () => ({ matches: true }));
  const row = await open(t);
  row.field.focus();
  await row.type('wrong');
  await row.enter();
  assert.ok(document.activeElement === row.field);
  await row.type('Grace');
  await row.enter();
  assert.ok(document.activeElement !== row.field);
  assert.deepEqual(row.sent, ['Grace']);
});

await test('"Saved" goes away after 4 seconds', async (t) => {
  const row = await open(t);
  await row.type('Grace');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await row.enter();
  await row.show('Grace');
  await row.answer();
  act(() => t.mock.timers.tick(3999));
  assert.equal(row.note(), 'Saved');
  act(() => t.mock.timers.tick(1));
  assert.equal(row.note(), '');
});

await test('a failure keeps the text, and the next Enter sends it again', async (t) => {
  const row = await open(t);
  await row.type('Grace');
  await row.enter();
  await row.answer('The server had a problem.');
  assert.equal(row.error(), 'The server had a problem.');
  assert.equal(row.field.value, 'Grace');
  await row.enter();
  assert.deepEqual(row.sent, ['Grace', 'Grace']);
});

for (const way of ['enter', 'blur'] as const)
  await test(`a text that changes during a save goes after it with ${way}`, async (t) => {
    const row = await open(t);
    await row.type('Grace');
    await row.enter();
    await row.type('Grace Hopper');
    await row[way]();
    assert.deepEqual(row.sent, ['Grace']);
    await row.answer();
    assert.deepEqual(row.sent, ['Grace', 'Grace Hopper']);
  });

for (const way of ['enter', 'leave'] as const)
  await test(`the old value goes to the server when it follows another text with ${way}`, async (t) => {
    const row = await open(t);
    await row.type('Grace');
    await row.enter();
    await row.type('Ada');
    await row[way]();
    await row.answer();
    assert.deepEqual(row.sent, ['Grace', 'Ada']);
    await row.answer();
    assert.deepEqual(row.sent, ['Grace', 'Ada']);
    assert.deepEqual(row.lost, []);
  });

await test('a value from another place is the one that a text is compared with', async (t) => {
  const row = await open(t);
  await row.type('Grace');
  await row.enter();
  await row.answer();
  await row.show('Grace');
  await row.show('Ada');
  await row.type('Grace');
  await row.enter();
  assert.deepEqual(row.sent, ['Grace', 'Grace']);
});

await test('a text that changes during a save waits while the person types', async (t) => {
  const row = await open(t);
  await row.type('Grace');
  await row.enter();
  await row.type('Grace H');
  await row.answer();
  assert.deepEqual(row.sent, ['Grace']);
  assert.equal(row.field.value, 'Grace H');
});

await test('a page that closes saves the text', async (t) => {
  const row = await open(t);
  await row.type('Grace');
  await row.leave();
  assert.deepEqual(row.sent, ['Grace']);
});

await test('a change of the window keeps the draft, and the way back saves it', async (t) => {
  const row = await open(t);
  row.field.focus();
  await row.type('Gra');
  await row.blur();
  assert.deepEqual(row.sent, []);
  assert.equal(row.field.value, 'Gra');
  const hasFocus = t.mock.method(document, 'hasFocus', () => false);
  row.field.blur();
  assert.deepEqual(row.sent, []);
  hasFocus.mock.mockImplementation(() => true);
  await row.blur();
  assert.deepEqual(row.sent, ['Gra']);
});

await test('a text that is not saved after its page closed goes to the app', async (t) => {
  const row = await open(t);
  await row.type(' Grace ');
  await row.leave();
  assert.deepEqual(row.lost, []);
  await row.answer('The server could not be reached.');
  assert.deepEqual(row.lost, ['Grace']);
});

await test('a wrong text goes to the app when its page closes', async (t) => {
  const row = await open(t);
  await row.type('wrong');
  await row.leave();
  assert.deepEqual(row.sent, []);
  assert.deepEqual(row.lost, ['wrong']);
});

await test('an empty text goes away with its page', async (t) => {
  const row = await open(t);
  await row.type(' ');
  await row.leave();
  assert.deepEqual(row.sent, []);
  assert.deepEqual(row.lost, []);
});

await test('Escape during a save goes back to the text on its way', async (t) => {
  const row = await open(t);
  await row.type('Grace');
  await row.enter();
  await row.type('Grace Hopper');
  await row.escape();
  assert.equal(row.field.value, 'Grace');
  await row.show('Grace');
  await row.answer();
  assert.deepEqual(row.sent, ['Grace']);
  assert.equal(row.note(), 'Saved');
  assert.equal(row.field.value, 'Grace');
});

await test('a page that closes right after a failure sends the text again', async (t) => {
  const row = await open(t);
  await row.type('Grace');
  await row.enter();
  await row.show('Grace');
  await row.answer('The server could not be reached.');
  await row.leave();
  assert.deepEqual(row.sent, ['Grace', 'Grace']);
  await row.answer('The server could not be reached.');
  assert.deepEqual(row.lost, ['Grace']);
});
