import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import { foldActionSpec, foldedSections, foldsOf } from './heading-fold.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import { orderedListNumbering } from './list-numbering.ts';
import { moveOutOf, textToMove } from './move-out.ts';
import { tableGridEditing } from './table-grid.ts';

// A busy machine can end a time budget of the parser. The clock stands still.
mock.method(Date, 'now', () => 0);

/** A view of a note whose caret is at `‸`, with the anchor of a range at `«`. */
function viewOf(source: string, isReadOnly = false) {
  const doc = source.replace('‸', '').replace('«', '');
  const head = source.replace('«', '').indexOf('‸');
  const anchor = source.replace('‸', '').indexOf('«');
  let state = parsedWhole(
    EditorState.create({
      doc,
      selection: EditorSelection.single(anchor === -1 ? head : anchor, head),
      extensions: [
        noteMarkdown(),
        orderedListNumbering(),
        tableGridEditing(),
        foldedSections(),
        EditorState.readOnly.of(isReadOnly),
      ],
    }),
  );
  return {
    composing: false,
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
    focus() {},
  };
}

function moved(source: string): readonly [string, string] | null {
  const view = viewOf(source);
  const moving = textToMove(view);
  if (moving === null) return null;
  assert.equal(moving.replace('[N](N.md)'), true, source);
  return [moving.text, view.state.doc.toString()];
}

await test('a block, a section, items and a selection leave the note', () => {
  for (const [source, text, rest] of [
    ['one\n\ntw‸o\n\nthree\n', 'two', 'one\n\n[N](N.md)\n\nthree\n'],
    ['one\n```\na‸\n```\ntwo', '```\na\n```', 'one\n\n[N](N.md)\n\ntwo'],
    ['> - a\n> - b‸', '- b', '> - a\n> - [N](N.md)'],
    ['- a\n  - [ ] b‸\n- c', '- [ ] b', '- a\n  - [N](N.md)\n- c'],
    [
      '# A\n\n## B‸\n\n- [ ] one\n- [x] two\n\n## C\n',
      '## B\n\n- [ ] one\n- [x] two',
      '# A\n\n[N](N.md)\n\n## C\n',
    ],
    ['1. a\n2. b‸\n   - c\n3. d', '2. b\n   - c', '1. a\n2. [N](N.md)\n3. d'],
    [
      '«one\n\n![a](attachments/a.png)‸\n\ntwo',
      'one\n\n![a](attachments/a.png)',
      '[N](N.md)\n\ntwo',
    ],
    ['one‸', 'one', '[N](N.md)'],
    [
      'one\n\n«---\n\ntwo\n\n---‸\n\nthree',
      '\n---\n\ntwo\n\n---',
      'one\n\n[N](N.md)\n\nthree',
    ],
  ] as const)
    assert.deepEqual(moved(source), [text, rest], source);
});

await test('each part keeps the definitions that it uses', () => {
  for (const [source, text, rest] of [
    [
      'a‸ [one][x] and [^1]\n\nb\n\n[X]: /x\n[^1]: see [two]\n\n[two]: /two',
      'a [one][x] and [^1]\n\n[X]: /x\n\n[^1]: see [two]\n\n[two]: /two',
      '[N](N.md)\n\nb\n\n[X]: /x\n[^1]: see [two]\n\n[two]: /two',
    ],
    [
      '«a\n\n[x]: /x\n[y]: /y‸\n\nb [x] and ![x][]\n',
      'a\n\n[x]: /x\n[y]: /y',
      '[N](N.md)\n\nb [x] and ![x][]\n\n\n[x]: /x\n',
    ],
    ['a‸ [x](/x) [ ] [z]\n\nb', 'a [x](/x) [ ] [z]', '[N](N.md)\n\nb'],
  ] as const)
    assert.deepEqual(moved(source), [text, rest], source);
});

await test('a definition at the end of a long note counts', () => {
  const middle = 'More words.\n\n'.repeat(3000);
  const doc = `one[^1]\n\n[^2]: second\n\n${middle}two[^2]\n\n[^1]: first\n`;
  const state = EditorState.create({ doc, extensions: [noteMarkdown()] });
  assert.ok(syntaxTree(state).length < doc.length);
  assert.equal(moveOutOf(state)?.text, 'one[^1]\n\n[^1]: first');
  const second = state.update({
    selection: { anchor: doc.indexOf('second') },
  }).state;
  const move = moveOutOf(second);
  assert.ok(move);
  const { doc: rest } = second.update(move.specOf('[N](N.md)')).state;
  assert.ok(rest.toString().endsWith('[^1]: first\n\n\n[^2]: second\n'));
});

await test('a closed section moves with its hidden text', () => {
  const view = viewOf('# A\n\none\n\n# B‸\n\ntwo\n\n# C\n');
  const closing = foldActionSpec(view.state, 'section');
  assert.ok(closing);
  view.dispatch(closing);
  assert.equal(foldsOf(view.state).length, 1);
  const moving = textToMove(view);
  assert.equal(moving?.text, '# B\n\ntwo');
  assert.equal(moving.replace('[N](N.md)'), true);
  assert.equal(view.state.doc.toString(), '# A\n\none\n\n[N](N.md)\n\n# C\n');
});

await test('a note that changed keeps the text, if it is not the same', () => {
  const near = viewOf('one\n\ntw‸o\n\nthree');
  const far = textToMove(near);
  near.dispatch({ changes: { from: 0, insert: 'new ' } });
  assert.equal(far?.replace('[N](N.md)'), true);
  assert.equal(near.state.doc.toString(), 'new one\n\n[N](N.md)\n\nthree');

  const view = viewOf('one\n\ntw‸o\n\nthree');
  const moving = textToMove(view);
  view.dispatch({ changes: { from: 5, insert: 'new ' } });
  assert.equal(moving?.replace('[N](N.md)'), false);
  assert.equal(view.state.doc.toString(), 'one\n\nnew two\n\nthree');
});

await test('a note that a person can only read gives nothing', () => {
  assert.equal(textToMove(viewOf('o‸ne', true)), null);
  assert.equal(textToMove({ ...viewOf('o‸ne'), composing: true }), null);
});

await test('no line is lost for any selection', () => {
  const lines = [
    '# A',
    '',
    'one [x]',
    '',
    '- a',
    '  - b',
    '- [ ] c',
    '',
    '## B',
    '> q',
    '',
    '| h |',
    '| - |',
    '| c |',
    '',
    '```',
    'code',
    '```',
    '',
    '[x]: /x',
    '',
    'end[^1]',
    '',
    '[^1]: note',
  ];
  const source = lines.join('\n');
  const starts = lines.map((_, at) =>
    at === 0 ? 0 : lines.slice(0, at).join('\n').length + 1,
  );
  let count = 0;
  for (const from of starts)
    for (const to of starts) {
      if (to < from) continue;
      const marked = `${source.slice(0, from)}«${source.slice(from, to)}‸${source.slice(to)}`;
      const parts = moved(marked);
      if (parts === null) continue;
      count += 1;
      const all = parts
        .join('\n')
        .split('\n')
        .map((line) => line.trim());
      for (const line of lines) assert.ok(all.includes(line.trim()), marked);
    }
  assert.ok(count > 200, String(count));
});
