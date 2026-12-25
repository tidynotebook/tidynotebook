import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EditorState,
  type EditorStateConfig,
  type TransactionSpec,
} from '@codemirror/state';
import { history, undo, redo } from '@codemirror/commands';
import { noteMarkdown, parsedWhole } from './language.ts';
import {
  imageReferenceAt,
  imageRemovalTarget,
  trackImageReference,
} from './image-removal.ts';

/** Publish the complete parse before tests inspect image syntax. */
function completeState(config: EditorStateConfig): EditorState {
  return parsedWhole(EditorState.create(config));
}

await test('only the selected repeated reference is removed and removal can be undone', () => {
  const source = '![Map](https://example.invalid/map.png)';
  const original = `${source}\n\n${source}\n`;
  let state = completeState({
    doc: original,
    extensions: [
      noteMarkdown({ headless: true }),
      imageRemovalTarget,
      history(),
    ],
  });
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch: (spec: TransactionSpec) => {
      state = parsedWhole(state.update(spec).state);
    },
  };
  const reference = trackImageReference(view, source.length + 2, source);
  const remove = reference?.remove;
  assert.ok(remove !== undefined);
  view.dispatch({ changes: { from: 0, insert: 'Before\n' } });
  assert.equal(
    reference?.current()?.from,
    'Before\n'.length + source.length + 2,
  );
  assert.equal(remove(), true);
  assert.equal(state.doc.toString(), `Before\n${source}\n\n\n`);
  const removed = state.doc.toString();
  assert.equal(remove(), false);
  assert.equal(reference?.current(), null);
  assert.equal(
    undo({
      state,
      dispatch: (transaction) => {
        state = transaction.state;
      },
    }),
    true,
  );
  assert.equal(state.doc.toString(), `Before\n${original}`);
  assert.equal(
    redo({
      state,
      dispatch: (transaction) => {
        state = transaction.state;
      },
    }),
    true,
  );
  assert.equal(state.doc.toString(), removed);
});

await test('changed references and read-only notes refuse removal', () => {
  const source = '![Map](https://example.invalid/map.png)';
  let state = completeState({
    doc: source,
    extensions: [noteMarkdown({ headless: true }), imageRemovalTarget],
  });
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch: (spec: TransactionSpec) => {
      state = parsedWhole(state.update(spec).state);
    },
  };
  const remove = trackImageReference(view, 0, source)?.remove;
  assert.ok(remove !== undefined);
  view.dispatch({ changes: { from: 2, to: 5, insert: 'New' } });
  assert.equal(remove(), false);
  state = completeState({
    doc: source,
    extensions: [
      noteMarkdown({ headless: true }),
      imageRemovalTarget,
      EditorState.readOnly.of(true),
    ],
  });
  const reference = trackImageReference(view, 0, source);
  assert.equal(reference?.current()?.from, 0);
  assert.equal(reference?.remove, undefined);
  assert.equal(imageReferenceAt(state, 0, 'wrong image'), null);
});

await test('a mapped reference that becomes code is not removed', () => {
  const source = '![Map](https://example.invalid/map.png)';
  const prefix = 'Before\n\n';
  let state = completeState({
    doc: `${prefix}${source}\n`,
    extensions: [noteMarkdown({ headless: true }), imageRemovalTarget],
  });
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch: (spec: TransactionSpec) => {
      state = parsedWhole(state.update(spec).state);
    },
  };
  const remove = trackImageReference(view, prefix.length, source)?.remove;
  assert.ok(remove !== undefined);
  view.dispatch({ changes: { from: 0, insert: '```\n' } });
  const code = state.doc.toString();
  assert.equal(remove(), false);
  assert.equal(state.doc.toString(), code);
});

/** The note after another width for the picture at `position`. */
function resized(
  doc: string,
  source: string,
  width: number | null,
): string | null {
  let state = completeState({
    doc,
    extensions: [noteMarkdown({ headless: true }), imageRemovalTarget],
  });
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch: (spec: TransactionSpec) => {
      state = parsedWhole(state.update(spec).state);
    },
  };
  const reference = trackImageReference(view, doc.lastIndexOf(source), source);
  if (reference?.resize?.(width) !== true) return null;
  const { from, to, source: written } = reference.current() ?? {};
  assert.equal(state.doc.sliceString(from ?? 0, to), written);
  return state.doc.toString();
}

await test('another width changes only the text of the selected picture', () => {
  const source = '![Map](a.png)';
  assert.equal(
    resized(`${source}\n\n${source}\n`, source, 200),
    `${source}\n\n![Map|200](a.png)\n`,
  );
  assert.equal(
    resized('![Map|200x90](a.png)', '![Map|200x90](a.png)', 400),
    '![Map|400](a.png)',
  );
  assert.equal(
    resized('![Map|200](a.png "T")', '![Map|200](a.png "T")', null),
    '![Map](a.png "T")',
  );
  assert.equal(
    resized('![Map][m]\n\n[m]: a.png', '![Map][m]', 200),
    '![Map|200][m]\n\n[m]: a.png',
  );
});

await test('a width in a table does not make a new cell', () => {
  assert.equal(
    resized('| A |\n| - |\n| ![Map](a.png) |', '![Map](a.png)', 200),
    '| A |\n| - |\n| ![Map\\|200](a.png) |',
  );
});

await test('a picture whose text names its definition keeps its text', () => {
  for (const source of ['![Map]', '![Map][]'])
    assert.equal(resized(`${source}\n\n[Map]: a.png`, source, 200), null);
});
