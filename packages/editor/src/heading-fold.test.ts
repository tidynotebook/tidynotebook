/** Folded sections: what they hide, and when they open by themselves. */
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { syntaxTreeAvailable } from '@codemirror/language';
import {
  EditorSelection,
  EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import {
  foldActionSpec,
  foldActionsOf,
  foldedSections,
  foldsOf,
  isHidden,
  openFoldSpec,
  sectionOnLine,
  shownPosition,
  type FoldAction,
} from './heading-fold.ts';
import {
  openDocumentSession,
  startDocument,
} from '@tidynotebook/note-document';
import { editorBinding } from '@tidynotebook/note-document/editor-bridge';
import { YSyncConfig, ySyncAnnotation } from 'y-codemirror.next';
import { historyStep } from './history-controls.ts';
import { noteMarkdown, parsedWhole } from './language.ts';

const note = [
  '# Garden',
  'Plan',
  '',
  '## Beds',
  'Herbs',
  '',
  '### North',
  'Shade',
  '',
  '## Tools',
  'Rake',
  '',
  '# House',
  'Roof',
].join('\n');

function stateOf(doc: string, anchor = 0): EditorState {
  return parsedWhole(
    EditorState.create({
      doc,
      selection: { anchor },
      extensions: [noteMarkdown({ headless: true }), foldedSections()],
    }),
  );
}

function changed(state: EditorState, spec: TransactionSpec | null) {
  assert.ok(spec !== null);
  return parsedWhole(state.update(spec).state);
}

const run = (state: EditorState, action: FoldAction): EditorState =>
  changed(state, foldActionSpec(state, action));

/** The text that a person sees, with `…` for each fold. */
function shown(state: EditorState): string {
  let text = '';
  let at = 0;
  for (const { from, to } of foldsOf(state)) {
    if (from < at) continue;
    text += `${state.sliceDoc(at, from)}…`;
    at = to;
  }
  return text + state.sliceDoc(at);
}

/** The note with the caret and the fold at the heading `## Beds`. */
const beds = (): EditorState =>
  run(stateOf(note, note.indexOf('Herbs')), 'section');
const bedsFolded = note.replace('\nHerbs\n\n### North\nShade', '…');

await test('a section goes to the next heading of the same level', () => {
  const state = beds();
  assert.equal(shown(state), bedsFolded);
  assert.equal(state.doc.toString(), note);
  assert.equal(
    state.selection.main.head,
    note.indexOf('## Beds') + '## Beds'.length,
  );
  assert.equal(shown(run(state, 'section')), '# Garden…\n\n# House\nRoof');
});

await test('all sections fold and open', () => {
  const all = run(stateOf(note), 'all');
  assert.equal(shown(all), '# Garden…\n\n# House…');
  assert.equal(foldsOf(all).length, 5);
  assert.equal(shown(run(all, 'open')), note);
  assert.equal(foldActionSpec(stateOf(note), 'open'), null);
});

await test('only the actions that change something are there', () => {
  const doc = `Plan\n\n${note}`;
  assert.deepEqual(foldActionsOf(stateOf(doc)), ['all']);
  const inBeds = stateOf(doc, doc.indexOf('Herbs'));
  assert.deepEqual(foldActionsOf(inBeds), ['section', 'all']);
  const all = run(inBeds, 'all');
  assert.deepEqual(foldActionsOf(all), ['open']);
  assert.deepEqual(foldActionsOf(stateOf('Plan\n\n# Empty\n')), []);
});

await test('headings of each form fold, and code or an empty heading does not', () => {
  assert.equal(
    shown(run(stateOf('Two\nlines\n===\n\nText\n'), 'all')),
    'Two\nlines\n===…\n',
  );
  assert.equal(
    shown(run(stateOf('---\ntags: a\n---\n# A\nText'), 'all')),
    '---\ntags: a\n---\n# A…',
  );
  assert.equal(foldActionSpec(stateOf('```\n# A\nText\n```'), 'all'), null);
  assert.equal(foldActionSpec(stateOf('# A\n\n# B\n'), 'all'), null);
  assert.equal(foldActionSpec(stateOf('> # A\n> Text'), 'all'), null);
  assert.equal(sectionOnLine(stateOf(note), note.indexOf('Plan')), null);
});

await test('a selection that goes into the hidden text opens it', () => {
  const at = note.indexOf('Shade');
  for (const selection of [
    EditorSelection.cursor(at),
    EditorSelection.range(at, at + 5),
    EditorSelection.range(0, at),
  ])
    assert.equal(shown(changed(beds(), { selection })), note);
  const over = changed(beds(), { selection: { anchor: 0, head: note.length } });
  assert.equal(shown(over), bedsFolded);
  assert.equal(over.sliceDoc(0, over.selection.main.to), note);
});

await test('only the folds over a place open', () => {
  const all = run(stateOf(note), 'all');
  const open = changed(all, { selection: { anchor: note.indexOf('Herbs') } });
  assert.equal(
    shown(open),
    note.replace('\nShade', '…').replace('\nRake', '…').replace('\nRoof', '…'),
  );
  assert.equal(openFoldSpec(all, note.indexOf('# House')), null);
  const place = openFoldSpec(all, note.indexOf('Rake'));
  assert.ok(shown(changed(all, place)).includes('Rake'));
});

await test('an own change in the hidden text opens it', () => {
  const at = note.indexOf('Herbs');
  for (const changes of [
    { from: at, insert: 'New ' },
    { from: at, to: at + 5 },
    { from: note.indexOf('Shade') + 5, insert: '!' },
    { from: note.indexOf('\nHerbs'), insert: '\nMore' },
    { from: 0, to: note.length, insert: '# Other\ntext' },
  ])
    assert.deepEqual(foldsOf(changed(beds(), { changes })), []);
});

await test('a change at another place keeps the fold', () => {
  const end = note.indexOf('## Beds') + '## Beds'.length;
  const state = changed(beds(), {
    changes: [
      { from: 0, insert: 'Before\n\n' },
      { from: end, insert: ' 2027' },
      { from: note.indexOf('Rake'), insert: 'Old ' },
    ],
  });
  assert.equal(
    shown(state),
    `Before\n\n${bedsFolded.replace('Beds', 'Beds 2027').replace('Rake', 'Old Rake')}`,
  );
});

await test('a line that is no heading any more hides nothing', () => {
  const start = note.indexOf('## Beds');
  for (const changes of [
    { from: start, to: start + 3 },
    { from: start + 5, insert: '\n' },
  ])
    assert.deepEqual(foldsOf(changed(beds(), { changes })), []);
});

await test('the end of a folded heading takes no hidden text', () => {
  const state = beds();
  const [range] = foldsOf(state);
  assert.ok(range);
  const start = note.indexOf('## Beds');
  const select = (anchor: number, head: number, userEvent = 'select') => {
    const next = changed(state, { selection: { anchor, head }, userEvent });
    assert.equal(shown(next), bedsFolded);
    const { main } = next.selection;
    return next.sliceDoc(main.from, main.to);
  };
  assert.equal(select(range.to, range.to), '');
  assert.equal(select(start, range.to), '## Beds');
  assert.equal(select(range.to, start), '## Beds');
  assert.equal(select(start, range.to + 1, 'select.pointer'), '## Beds');
  const more = select(start, range.to + 1);
  assert.ok(more.includes('Shade'));
});

await test('a deletion of a selection with a closed section opens it first', () => {
  const start = note.indexOf('## Beds');
  const [range] = foldsOf(beds());
  assert.ok(range);
  const selection = { anchor: start, head: range.to + 1 };
  const changes = { from: start, to: range.to + 1 };
  const selected = changed(beds(), { selection });
  assert.equal(shown(selected), bedsFolded);
  for (const spec of [
    { changes, userEvent: 'delete.selection' },
    { changes, userEvent: 'delete.cut' },
    { changes: { ...changes, insert: 'x' }, userEvent: 'input.type' },
    { changes: { ...changes, insert: 'x' }, userEvent: 'input.paste' },
  ]) {
    const first = changed(selected, spec);
    assert.equal(first.doc.toString(), note);
    assert.deepEqual(foldsOf(first), []);
    assert.ok(first.selection.eq(selected.selection));
    const second = changed(first, spec);
    assert.equal(second.doc.toString().includes('Herbs'), false);
  }
});

await test('a move, an input method, another person and undo change a closed section at once', () => {
  const start = note.indexOf('## Beds');
  const end = note.indexOf('## Tools');
  const selected = changed(beds(), { selection: { anchor: start, head: end } });
  for (const userEvent of [
    'move.line',
    'input.type.compose.start',
    'undo',
    'redo',
    undefined,
  ]) {
    const next = changed(selected, {
      changes: { from: start, to: end },
      ...(userEvent === undefined ? {} : { userEvent }),
    });
    assert.equal(next.doc.toString().includes('Herbs'), false);
  }
});

await test('a selection of the whole note has all the text', () => {
  const all = run(stateOf(note), 'all');
  const whole = changed(all, { selection: { anchor: 0, head: note.length } });
  const erase = {
    changes: { from: 0, to: note.length },
    userEvent: 'delete.selection',
  };
  assert.equal(changed(whole, erase).doc.toString(), '');
  const one = '# One\nText';
  const closed = run(stateOf(one), 'all');
  const line = changed(closed, { selection: { anchor: 0, head: one.length } });
  assert.equal(line.selection.main.to, one.length);
  const first = changed(line, {
    changes: { from: 0, to: one.length },
    userEvent: 'delete.selection',
  });
  assert.equal(first.doc.toString(), one);
  assert.deepEqual(foldsOf(first), []);
});

const session = openDocumentSession(startDocument(note));
test.after(() => session.destroy());
const { awareness, text } = editorBinding(session);
const fromDocument = ySyncAnnotation.of(new YSyncConfig(text, awareness));

/** A change that comes from another person. */
const remote = (
  state: EditorState,
  changes: TransactionSpec['changes'],
): EditorState =>
  changed(state, {
    ...(changes === undefined ? {} : { changes }),
    annotations: fromDocument,
  });

await test('a change of another person in the hidden text keeps it closed', () => {
  const herbs = note.indexOf('Herbs');
  const end = note.indexOf('Shade') + 5;
  for (const changes of [
    { from: herbs, insert: 'New ' },
    { from: herbs, to: herbs + 5 },
    { from: end, insert: '!' },
    { from: end, insert: '\n\nMore\n\n#### Low\nText' },
    { from: note.indexOf('### North'), to: end },
  ]) {
    const next = remote(beds(), changes);
    assert.equal(shown(next).replace(/\n{3,}/, '\n\n'), bedsFolded);
    assert.equal(foldsOf(next).length, 1);
  }
});

await test('a slow parser does not open a section that another person changes', () => {
  const start = beds();
  const added = `${'\n\nMint'.repeat(400)}\n\n## Paths\nGravel`;
  let time = 0;
  mock.method(Date, 'now', () => (time += 8));
  let late: EditorState;
  try {
    late = start.update({
      changes: { from: note.indexOf('Shade') + 5, insert: added },
      annotations: fromDocument,
    }).state;
  } finally {
    mock.restoreAll();
  }
  assert.ok(!syntaxTreeAvailable(late, added.length));
  assert.equal(foldsOf(late).length, 1);
  assert.equal(
    shown(parsedWhole(late)),
    bedsFolded.replace('…', '…\n\n## Paths\nGravel'),
  );
});

await test('an own undo and redo in the hidden text open it', () => {
  const herbs = note.indexOf('Herbs');
  for (const changes of [
    { from: herbs, insert: 'New ' },
    { from: herbs, to: herbs + 5 },
  ]) {
    const next = changed(beds(), {
      changes,
      annotations: [fromDocument, historyStep.of(true)],
    });
    assert.deepEqual(foldsOf(next), []);
  }
});

await test('a new section of another person below a closed one is in view', () => {
  const end = note.indexOf('Shade') + 5;
  const next = remote(beds(), { from: end, insert: '\n\n## New\nText' });
  assert.equal(shown(next), bedsFolded.replace('…', '…\n\n## New\nText'));
});

await test('a change of another person at the edge or of the heading opens it', () => {
  const start = note.indexOf('## Beds');
  const line = start + '## Beds'.length;
  const end = note.indexOf('Shade') + 5;
  for (const changes of [
    { from: line, insert: '\nNew' },
    { from: line, to: line + 3 },
    { from: end - 2, to: end + 1 },
    { from: start, to: start + 1 },
    { from: start, to: end },
    { from: line + 1, to: end + 2 },
  ])
    assert.deepEqual(foldsOf(remote(beds(), changes)), []);
});

await test('a fold opens when its line is no heading of the same level', () => {
  const start = note.indexOf('## Beds');
  for (const changes of [
    { from: start, insert: '#' },
    { from: start, to: start + 1 },
    { from: 0, insert: '```\n' },
    { from: 0, insert: '<!--\n' },
  ])
    assert.deepEqual(foldsOf(changed(beds(), { changes })), []);
  const two = 'Title\n===\nText';
  const line = { changes: { from: 5, insert: '\n' } };
  assert.deepEqual(foldsOf(changed(run(stateOf(two), 'all'), line)), []);
  const rule = 'Title\n---\nText\n\n---\n';
  assert.deepEqual(
    foldsOf(
      changed(run(stateOf(`A\n\n${rule}`), 'all'), {
        changes: { from: 0, to: 3, insert: '---\n' },
      }),
    ),
    [],
  );
});

await test('a key that deletes past the mark opens the section first', () => {
  const line = note.indexOf('## Beds') + '## Beds'.length;
  const [range] = foldsOf(beds());
  assert.ok(range);
  for (const from of [line, line - 3]) {
    const spec = {
      changes: { from, to: range.to },
      userEvent: 'delete.forward',
    };
    const first = changed(
      changed(beds(), { selection: { anchor: from } }),
      spec,
    );
    assert.equal(first.doc.toString(), note);
    assert.deepEqual(foldsOf(first), []);
  }
});

await test('the room after the mark belongs to the heading', () => {
  const state = beds();
  const [range] = foldsOf(state);
  assert.ok(range);
  assert.equal(shownPosition(state, range.to), range.from);
  assert.equal(shownPosition(state, range.from), range.from);
  assert.equal(shownPosition(state, range.to + 1), range.to + 1);
  assert.equal(isHidden(state, note.indexOf('Herbs')), true);
  assert.equal(isHidden(state, range.from), false);
});
