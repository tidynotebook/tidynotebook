import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useRef, useState } from 'react';
import { firstTyped } from './typed-ahead.ts';
import { useTypedAhead } from './use-typed-ahead.ts';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  HTMLTextAreaElement: page.HTMLTextAreaElement,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

type Line = {
  readonly text: string;
  readonly type: (text: string) => void;
  readonly ahead: ReturnType<typeof useTypedAhead>;
};

/** An add line whose saves end when the test says so. */
async function draw(
  t: { after: (run: () => Promise<void>) => void },
  typed = '',
) {
  const saves: string[] = [];
  let closes = 0;
  let line: Line | undefined;
  function Editor(props: { typed: string; created: (typed: string) => void }) {
    const [first] = useState(() => firstTyped(props.typed));
    const [text, setText] = useState(first.line);
    const field = useRef<HTMLTextAreaElement>(null);
    const add = () => {
      saves.push(text);
      ahead.start();
    };
    const ahead = useTypedAhead({
      line: text,
      setLine: setText,
      field,
      rest: first.rest,
      ready: true,
      add,
      created: props.created,
      close: () => {
        closes += 1;
      },
    });
    line = {
      text,
      type: (more) => setText((now) => now + more),
      ahead: { ...ahead, start: add },
    };
    return createElement('textarea', {
      ref: field,
      value: text,
      readOnly: true,
    });
  }
  function List() {
    const [state, setState] = useState({ added: 0, typed });
    return createElement(Editor, {
      key: state.added,
      typed: state.typed,
      created: (next) =>
        setState(({ added }) => ({ added: added + 1, typed: next })),
    });
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  await act(async () => root.render(createElement(List)));
  const now = () => {
    assert.ok(line);
    return line;
  };
  return {
    saves,
    closes: () => closes,
    text: () => now().text,
    words: () => now().ahead.words(),
    type: (text: string) => act(async () => now().type(text)),
    run: (step: 'enter' | 'leave' | 'start' | 'saved' | 'failed') =>
      act(async () => now().ahead[step]()),
  };
}

await test('the text typed during a save starts the next task', async (t) => {
  const list = await draw(t);
  await list.type('Alpha one');
  await list.run('start');
  await list.type('Bra');
  assert.equal(list.words(), 'Alpha one Bra');
  await list.run('saved');
  assert.equal(list.text(), 'Bra');
  await list.type('vo two');
  assert.equal(list.text(), 'Bravo two');
  assert.deepEqual(list.saves, ['Alpha one']);
});

await test('Enter during a save adds the next task one time, in its order', async (t) => {
  const list = await draw(t);
  await list.type('Alpha');
  await list.run('start');
  await list.type('Bravo');
  await list.run('enter');
  await list.type('Charlie');
  await list.run('enter');
  await list.type('De');
  await list.run('saved');
  assert.deepEqual(list.saves, ['Alpha', 'Bravo']);
  await list.type('l');
  await list.run('saved');
  assert.deepEqual(list.saves, ['Alpha', 'Bravo', 'Charlie']);
  await list.type('ta');
  await list.run('saved');
  assert.equal(list.text(), 'Delta');
  assert.deepEqual(list.saves, ['Alpha', 'Bravo', 'Charlie']);
});

await test('a save that failed gives back its words and the words after them', async (t) => {
  const list = await draw(t);
  await list.type('Alpha');
  await list.run('start');
  await list.type('Bravo');
  await list.run('enter');
  await list.run('failed');
  assert.equal(list.text(), 'Alpha Bravo ');
});

await test('Escape during a save closes the line after it', async (t) => {
  const list = await draw(t);
  await list.type('Alpha');
  await list.run('start');
  await list.run('leave');
  assert.equal(list.closes(), 0);
  await list.run('saved');
  assert.equal(list.closes(), 1);
  assert.equal(list.text(), '');
});

await test('text with Enter from before the field adds its tasks', async (t) => {
  const list = await draw(t, 'Alpha\nBra');
  assert.deepEqual(list.saves, ['Alpha']);
  await list.run('saved');
  assert.equal(list.text(), 'Bra');
  assert.deepEqual(list.saves, ['Alpha']);
});
