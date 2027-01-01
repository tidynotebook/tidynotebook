/**
 * Live preview decoration checks.
 *
 * The decorations come from the Markdown syntax tree, so these tests build a
 * real `EditorState` with the note language and read the decoration set. No
 * DOM is needed: a decoration is data until a view renders it, and the two
 * widgets that do build DOM are checked through their range and their kind
 * rather than through their element.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { syntaxTree } from '@codemirror/language';
import { SearchCursor, search } from '@codemirror/search';
import {
  EditorState,
  RangeSet,
  type Extension,
  type Range,
  type TransactionSpec,
} from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { noteMarkdown, parsedWhole } from './language.ts';
import {
  buildPreview,
  livePreview,
  previewNeedsRebuild,
  type PreviewBuild,
} from './live-preview.ts';
import { layoutClasses } from './live-preview/cells.ts';
import {
  delimiterRowParts,
  tableAlignments,
} from './live-preview/delimiter-row.ts';
import type { PreviewNode } from './live-preview/structure.ts';
import { headingLevel } from './heading-text.ts';
import { closeFenceSpec } from './fence-close.ts';
import { richWidgets } from './widgets.ts';

/**
 * Builds a state whose whole document is parsed.
 *
 * A view parses at least its viewport before it renders, so the preview
 * reads a ready tree there. A headless state parses in slices, so this
 * reads through `parsedWhole`, which pumps that work into the state field
 * until the tree covers the document or refuses.
 */
function stateOf(doc: string): EditorState {
  return parsedWhole(
    EditorState.create({ doc, extensions: [noteMarkdown({ headless: true })] }),
  );
}

/**
 * The class names of a decoration, or `null` when it sets none.
 *
 * `Decoration.spec` is the object that the caller passed, so CodeMirror
 * declares nothing about it. These readers check each member that the tests
 * below read, so a decoration built in another shape fails the test instead
 * of passing it by accident.
 */
function specClass(spec: unknown): string | null {
  if (typeof spec !== 'object' || spec === null) return null;
  if (!('class' in spec)) return null;
  const className: unknown = spec.class;
  return typeof className === 'string' ? className : null;
}

/** The constructor name of the widget of a decoration, or `null`. */
function specWidget(spec: unknown): string | null {
  if (typeof spec !== 'object' || spec === null) return null;
  if (!('widget' in spec)) return null;
  const widget: unknown = spec.widget;
  if (typeof widget !== 'object' || widget === null) return null;
  return widget.constructor.name;
}

/**
 * Calls `each` for every decoration of one build in a range: the look of the
 * text first, then the cells of the lines, which the view draws as outer
 * decorations.
 */
function eachDecoration(
  built: PreviewBuild,
  from: number,
  to: number,
  each: (from: number, to: number, value: Decoration) => void,
): void {
  for (const set of [built.decorations, built.layout])
    set.between(from, to, each);
}

/** One decoration, described as text so a test can assert on it. */
type Described = {
  readonly from: number;
  readonly to: number;
  readonly kind: 'line' | 'mark' | 'hide' | 'widget';
  readonly value: string;
};

/**
 * Lists the decorations of one document with the given selection.
 *
 * The default selection sits on the empty last line, away from every
 * construct, because a cursor on a line is what reveals that line.
 */
function describe(
  doc: string,
  selection: { from: number; to: number; caret?: number } = {
    from: doc.length,
    to: doc.length,
  },
): readonly Described[] {
  const state = stateOf(doc);
  const built = buildPreview(
    state,
    [{ from: 0, to: state.doc.length }],
    selection,
  );
  const found: Described[] = [];
  eachDecoration(built, 0, state.doc.length, (from, to, value) => {
    const widget = specWidget(value.spec);
    if (widget !== null)
      found.push({ from, to, kind: 'widget', value: widget });
    else {
      const className = specClass(value.spec);
      if (className === null) found.push({ from, to, kind: 'hide', value: '' });
      else
        found.push({
          from,
          to,
          kind: from === to ? 'line' : 'mark',
          value: className,
        });
    }
  });
  return found;
}

/** The structure the preview reports for one document. */
function structureOf(doc: string): readonly PreviewNode[] {
  const state = stateOf(doc);
  return buildPreview(state, [{ from: 0, to: state.doc.length }], {
    from: state.doc.length,
    to: state.doc.length,
  }).structure;
}

/** Whether a decoration of the given kind and class covers a range. */
function has(
  found: readonly Described[],
  kind: Described['kind'],
  value: string,
  from?: number,
  to?: number,
): boolean {
  return found.some(
    (item) =>
      item.kind === kind &&
      item.value.split(' ').includes(value) &&
      (from === undefined || item.from === from) &&
      (to === undefined || item.to === to),
  );
}

await test('a wiki link shows only its label until the caret touches it', () => {
  const doc = 'See [[Meeting notes|the meeting]].\n';
  const label = doc.indexOf('the meeting');
  const shown = describe(doc);
  assert.ok(
    has(shown, 'mark', 'cm-np-link', label, label + 'the meeting'.length),
  );
  assert.ok(has(shown, 'hide', '', 4, label));
  const selected = describe(doc, { from: label, to: label });
  assert.ok(has(selected, 'mark', 'cm-np-link-open', 4, doc.length - 2));
  assert.ok(!has(selected, 'hide', '', 4, label));
});

/** The source text a reader still sees, with hidden ranges removed. */
function visibleText(
  doc: string,
  selection: { from: number; to: number } = {
    from: doc.length,
    to: doc.length,
  },
): string {
  const hidden = describe(doc, selection).filter(
    (item) => item.kind === 'hide' || item.kind === 'widget',
  );
  let text = '';
  let at = 0;
  for (const range of [...hidden].sort(
    (left, right) => left.from - right.from,
  )) {
    if (range.from < at) continue;
    text += doc.slice(at, range.from);
    at = range.to;
  }
  return text + doc.slice(at);
}

/** The labels that give a hanging source the box of its drawn marker. */
function hangingLabels(
  doc: string,
  selection: { from: number; to: number },
): readonly string[] {
  const state = stateOf(doc);
  const built = buildPreview(state, [{ from: 0, to: doc.length }], selection);
  const labels: string[] = [];
  eachDecoration(built, 0, doc.length, (_from, _to, value) => {
    const label: unknown = value.spec.attributes?.['data-label'];
    if (typeof label === 'string') labels.push(label);
  });
  return labels;
}

await test('each mark that the caret opens is quiet', () => {
  for (const [doc, caret, marks] of [
    ['a [[Note|name]] b', 10, ['[[Note|', ']]']],
    ['a [[Note]] b', 5, ['[[', ']]']],
    ['a $x^2$ b', 4, ['$', '$']],
    ['$$\nx\n$$', 3, ['$$', '$$']],
    ['a\n\n---', 5, ['---']],
    ['Title\n===', 7, ['===']],
    ['a \\* b', 3, ['\\']],
    ['a\\\nb', 1, ['\\']],
  ] as const) {
    const found = describe(doc, { from: caret, to: caret });
    let at = 0;
    for (const mark of marks) {
      const from = doc.indexOf(mark, at);
      at = from + mark.length;
      assert.ok(has(found, 'mark', 'cm-np-marker', from, at), `${mark} ${doc}`);
    }
  }
});

await test('every heading level gets its own line class', () => {
  const doc = '# a\n\n## b\n\n### c\n\n#### d\n\n##### e\n\n###### f\n';
  const found = describe(doc);
  for (let level = 1; level <= 6; level += 1)
    assert.ok(
      has(found, 'line', `cm-np-h${String(level)}`),
      `h${String(level)}`,
    );
  assert.equal(visibleText(doc).trim().split('\n\n').join(''), 'abcdef');
});

await test('a setext heading is reported at its level', () => {
  assert.deepEqual(structureOf('Title\n=====\n'), [
    { kind: 'heading', level: 1, text: 'Title' },
  ]);
  assert.deepEqual(structureOf('Title\n-----\n'), [
    { kind: 'heading', level: 2, text: 'Title' },
  ]);
});

await test('the heading marker comes back when the cursor is on its line', () => {
  const doc = '# Title\n';
  assert.equal(visibleText(doc, { from: 5, to: 5 }), '# Title\n');
  assert.equal(visibleText(doc, { from: 8, to: 8 }), 'Title\n');
});

await test('emphasis hides both delimiters and reveals both together', () => {
  const doc = 'a **bold** b\n';
  const found = describe(doc);
  assert.ok(has(found, 'mark', 'cm-np-bold', 2, 10));
  assert.equal(visibleText(doc), 'a bold b\n');
  // The cursor inside the word reveals the whole construct, never one side.
  assert.equal(visibleText(doc, { from: 6, to: 6 }), 'a **bold** b\n');
});

await test('an escaped star is never emphasis and shows without its backslash', () => {
  const doc = 'plain \\*star\\* text\n';
  assert.equal(visibleText(doc), 'plain *star* text\n');
  assert.ok(!has(describe(doc), 'mark', 'cm-np-italic'));
  // Only the escape that the cursor touches shows its source.
  assert.equal(visibleText(doc, { from: 8, to: 8 }), 'plain \\*star* text\n');
});

await test('a backslash that escapes nothing stays', () => {
  for (const doc of ['C:\\notes and \\d\n', '`a \\* b`\n', '```\n\\*\n```\n'])
    assert.ok(visibleText(doc).includes('\\'), doc);
});

await test('an intraword underscore is not emphasis', () => {
  assert.ok(!has(describe('do_a_thing here\n'), 'mark', 'cm-np-italic'));
});

await test('inline code hides its ticks and keeps the mono class', () => {
  const doc = 'call `run()` now\n';
  assert.ok(has(describe(doc), 'mark', 'cm-np-code', 5, 12));
  assert.equal(visibleText(doc), 'call run() now\n');
});

await test('a link hides its target and shows it when the cursor is inside', () => {
  const doc = 'see [label](https://example.com/p) here\n';
  assert.ok(has(describe(doc), 'mark', 'cm-np-link'));
  assert.equal(visibleText(doc), 'see label here\n');
  assert.equal(visibleText(doc, { from: 8, to: 8 }), doc);
});

await test('an address in the label of a link stays visible', () => {
  for (const [source, shown] of [
    ['[https://a.example](https://b.example)', 'https://a.example'],
    ['[www.a.example](https://b.example "T")', 'www.a.example'],
    ['[www.a.example](<https://b.example>)', 'www.a.example'],
    ['[**www.a.example**](https://b.example)', 'www.a.example'],
    ['[<https://a.example>](https://b.example)', 'https://a.example'],
    ['[www.a.example](\n> https://b.example)', 'www.a.example\n'],
    ['[www.a.example][ref]', '[www.a.example][ref]'],
    ['[see www.a.example]', '[see www.a.example]'],
  ] as const)
    assert.equal(visibleText(`> ${source} y\n`), `${shown} y\n`, source);
});

await test('one mark covers a link with an address in its label', () => {
  const links = describe('[**www.a.example**](https://b.example)\n').filter(
    (item) => item.value.includes('cm-np-link'),
  );
  assert.deepEqual(
    links.map((item) => [item.from, item.to]),
    [[0, 38]],
  );
});

await test('an autolink and a bare URL are styled as links', () => {
  const found = describe('<https://example.com/x> and https://bare.example\n');
  const links = found.filter(
    (item) => item.kind === 'mark' && item.value.includes('cm-np-link'),
  );
  assert.ok(links.length >= 2);
  assert.equal(
    visibleText('<https://example.com/x> and https://bare.example\n'),
    'https://example.com/x and https://bare.example\n',
  );
});

await test('both thematic break forms render as a rule and never as a bullet', () => {
  for (const rule of ['---', '***']) {
    const doc = `text\n\n${rule}\n\nmore\n`;
    const found = describe(doc);
    assert.ok(has(found, 'widget', 'RuleWidget'), rule);
    assert.ok(!has(found, 'widget', 'BulletWidget'), rule);
    assert.deepEqual(structureOf(doc), [{ kind: 'thematic-break' }]);
  }
});

await test('leading YAML front matter stays editable and is not a heading', () => {
  const doc = '---\ntitle: Example\ntags: [one, two]\n---\n\n# Body\n';
  const found = describe(doc);
  const metadataLines = found.filter(
    (item) => item.kind === 'line' && item.value === 'cm-np-front-matter',
  );
  assert.deepEqual(
    metadataLines.map((item) => item.from),
    [0, 4, 19, 36],
  );
  for (const [edge, from] of [
    ['cm-np-front-matter-open', 0],
    ['cm-np-front-matter-close', 36],
  ])
    assert.deepEqual(
      found.filter(({ value }) => value === edge).map((item) => item.from),
      [from],
    );
  assert.ok(!has(found, 'line', 'cm-np-h2'));
  assert.ok(!has(found, 'widget', 'RuleWidget'));
  assert.deepEqual(structureOf(doc), [
    { kind: 'front-matter' },
    { kind: 'heading', level: 1, text: 'Body' },
  ]);
  assert.ok(visibleText(doc).startsWith('---\ntitle: Example\n'));
});

await test('a bullet is replaced at every depth', () => {
  const doc = '- a\n  - b\n    - c\n';
  const bullets = describe(doc).filter(
    (item) => item.kind === 'widget' && item.value === 'BulletWidget',
  );
  assert.equal(bullets.length, 3);
  assert.deepEqual(structureOf(doc), [
    { kind: 'list-item', depth: 1, ordered: false, value: null },
    { kind: 'list-item', depth: 2, ordered: false, value: null },
    { kind: 'list-item', depth: 3, ordered: false, value: null },
  ]);
});

/**
 * The drawn label of every ordered marker, in document order.
 *
 * A widget is data until a view renders it, so the label is read from the
 * widget the decoration carries, and a widget of another shape fails.
 */
function orderedLabels(
  doc: string,
  selection?: { from: number; to: number },
): readonly string[] {
  const state = stateOf(doc);
  const built = buildPreview(
    state,
    [{ from: 0, to: state.doc.length }],
    selection ?? { from: state.doc.length, to: state.doc.length },
  );
  const labels: { from: number; label: string }[] = [];
  built.decorations.between(0, state.doc.length, (from, _to, value) => {
    const spec: unknown = value.spec;
    if (typeof spec !== 'object' || spec === null || !('widget' in spec))
      return;
    const widget: unknown = spec.widget;
    if (typeof widget !== 'object' || widget === null) return;
    if (widget.constructor.name !== 'OrderedMarkerWidget') return;
    assert.ok('label' in widget && typeof widget.label === 'string');
    labels.push({ from, label: widget.label });
  });
  // A mark that holds a widget puts the widget on a layer of its own, so the
  // set reports the layers one after the other. The document order is the
  // order a person reads.
  return labels
    .sort((left, right) => left.from - right.from)
    .map((entry) => entry.label);
}

await test('an ordered marker shows the style of its depth', () => {
  // The defect this covers: every depth kept its written decimal number, so
  // a nested list showed no hierarchy.
  const doc = [
    '1. one',
    '   1. one a',
    '      1. one a i',
    '         1. one a i 1',
    '            1. one a i 1 A',
    '      2. one a ii',
    '   2. one b',
    '2. two',
    '',
  ].join('\n');
  assert.deepEqual(orderedLabels(doc), [
    '1.',
    'a.',
    'i.',
    '1.',
    'a.',
    'ii.',
    'b.',
    '2.',
  ]);
});

await test('a bullet list between two ordered lists does not count as a level', () => {
  const doc = '1. one\n   - bullet\n     1. inner\n';
  assert.deepEqual(orderedLabels(doc), ['1.', 'a.']);
});

await test('an ordered item shows the value a reader gives it', () => {
  // CommonMark numbers a list from its first item, so a later number in the
  // source says nothing a reader shows. The label follows the reader.
  const doc = '3. three\n3. four\n9. five\n';
  assert.deepEqual(orderedLabels(doc), ['3.', '4.', '5.']);
  assert.deepEqual(
    structureOf(doc).map((node) =>
      node.kind === 'list-item' ? node.value : null,
    ),
    [3, 4, 5],
  );
  // A nested list starts its own count and leaves its parent alone. The
  // nested list starts at one, because CommonMark lets no other number start
  // a list that interrupts the text of its item.
  assert.deepEqual(
    orderedLabels('2. two\n   1. inner\n   1. next\n3. three\n'),
    ['2.', 'a.', 'b.', '3.'],
  );
});

await test('an ordered marker keeps its label while the caret edits its item', () => {
  const doc = '1. one\n   1. inner\n2. two\n';
  const inner = doc.indexOf('inner');
  const found = describe(doc, { from: inner, to: inner });
  assert.deepEqual(orderedLabels(doc, { from: inner, to: inner }), [
    '1.',
    'a.',
    '2.',
  ]);
  const marker = doc.indexOf('1. inner');
  assert.ok(has(found, 'widget', 'OrderedMarkerWidget', marker, marker + 2));
});

await test('an ordered marker shows its source in the place of its label', () => {
  const doc = '1. one\n   1. inner\n2. two\n';
  const marker = doc.indexOf('1. inner');
  const selection = { from: marker, to: marker + 2 };
  const found = describe(doc, selection);
  assert.ok(has(found, 'mark', 'cm-np-list-number', marker, marker + 2));
  assert.deepEqual(orderedLabels(doc, selection), ['1.', '2.']);
  // The defect this covers: the indentation and the gap came back with the
  // source, so the number and the text of the item moved.
  assert.equal(visibleText(doc, selection), 'one\n1.inner\ntwo\n');
  assert.ok(has(found, 'line', 'cm-np-list-nested'));
  // The label keeps its width, so a wider or a narrower source moves nothing.
  assert.deepEqual(hangingLabels(doc, selection), ['a.']);
});

await test('the count of a long list starts at its first item inside the viewport', () => {
  // A view builds the visible ranges only, so a build that starts inside a
  // list must still count from the first item of that list.
  const doc = Array.from(
    { length: 40 },
    (_, index) => `${String(index + 1)}. item`,
  ).join('\n');
  const state = stateOf(doc);
  const from = state.doc.line(30).from;
  const built = buildPreview(state, [{ from, to: state.doc.line(31).to }], {
    from: -1,
    to: -1,
  });
  assert.deepEqual(
    built.structure.map((node) =>
      node.kind === 'list-item' ? node.value : null,
    ),
    [30, 31],
  );
});

await test('a range that covers the note draws it as a range outside of it does', () => {
  // The defect this covers: Select all showed every source, so the text moved.
  const doc = [
    '# One ##',
    '',
    '3. a',
    '3. b',
    '   - c',
    '',
    '- [ ] d',
    '',
    '- [x] e',
    '',
    '> [!NOTE]',
    '> > f',
    '',
    '**g** *h* ~~i~~ ==j== `k` [l](https://l.example) [[m]] \\* <kbd>n</kbd>',
    '',
    '---',
    '',
    'o[^1]',
    '',
    '[^1]: p',
    '',
    '```js',
    'q',
    '```',
    '',
    'r',
  ].join('\n');
  const drawn = (from: number, to: number): readonly string[] =>
    describe(doc, { from, to })
      .filter(({ value }) => value !== 'cm-np-task-selected')
      .map((item) => JSON.stringify(item))
      .sort();
  assert.deepEqual(drawn(0, doc.length), drawn(-1, -1));
});

await test('a copy of a drawn task takes its Markdown', () => {
  const doc = '- [ ] text\n\nEnd\n';
  const state = EditorState.create({
    doc,
    extensions: [noteMarkdown({ headless: true }), livePreview()],
  }).update({
    selection: { anchor: 0, head: 10 },
  }).state;
  const { from, to } = state.selection.main;
  const copied = state
    .facet(EditorView.clipboardOutputFilter)
    .reduce((text, filter) => filter(text, state), state.sliceDoc(from, to));
  assert.equal(copied, '- [ ] text');
  assert.equal(visibleText(doc, { from, to }).slice(0, 4), 'text');
});

await test('a range that ends in an inline construct keeps its marks hidden', () => {
  for (const [element, shown] of [
    ['**ab**', 'ab'],
    ['*ab*', 'ab'],
    ['~~ab~~', 'ab'],
    ['==ab==', 'ab'],
    ['`ab`', 'ab'],
    ['[ab](https://l.example "t")', 'ab'],
    ['<https://l.example>', 'https://l.example'],
    ['[[ab]]', 'ab'],
    ['[[note|ab]]', 'ab'],
    ['[^ab]', 'ab'],
    ['<kbd>ab</kbd>', 'ab'],
  ] as const) {
    const rest = '\n\n[^ab]: n\n';
    const doc = `x ${element} y${rest}`;
    const at = 2 + element.lastIndexOf(shown) + 1;
    const text = (from: number, to: number) =>
      visibleText(doc, { from, to }).split('\n')[0];
    assert.equal(text(at, at), `x ${element} y`);
    for (const [from, to] of [
      [0, at],
      [at, doc.indexOf(' y') + 2],
      [at - 1, at - 1 + shown.length],
    ] as const)
      assert.equal(text(from, to), `x ${shown} y`, element);
  }
});

await test('the hidden marks of a link are two ranges', () => {
  const doc = 'x [ab](https://l.example "t") y';
  const state = stateOf(doc);
  const { hidden } = buildPreview(state, [{ from: 0, to: doc.length }], {
    from: 0,
    to: 1,
  });
  const steps: number[][] = [];
  hidden.between(0, doc.length, (from, to) => {
    steps.push([from, to]);
  });
  assert.deepEqual(steps, [
    [2, 3],
    [5, doc.length - 2],
  ]);
});

await test('the source of a block marker hangs beside the text', () => {
  // An element after the source keeps composed text out of the margin.
  for (const [doc, from, to, className] of [
    ['## One', 0, 3, 'cm-np-heading-mark'],
    ['> ###### One', 2, 9, 'cm-np-heading-mark-long'],
    ['> One', 0, 2, 'cm-np-quote-mark'],
    ['[^1]: One', 0, 5, 'cm-np-footnote-mark'],
  ] as const) {
    const at = doc.length - 1;
    const found = describe(doc, { from: at, to: at });
    assert.ok(has(found, 'mark', 'cm-np-hang', from, to), doc);
    assert.ok(has(found, 'mark', className, from, to), doc);
    assert.ok(has(found, 'mark', 'cm-np-hang-source', from, to), doc);
    assert.ok(
      found.some((item) => item.kind === 'widget' && item.from === to),
      doc,
    );
  }
});

await test('the marker line of an item is one row of a lead and a body', () => {
  // The defect this covers: the editor wraps every line, so the second line
  // of a long item started again at the left edge, under the box or the
  // bullet, and one item read as two. The lead holds the indentation and the
  // marker, the body holds the text, and the body is the box that wraps.
  for (const item of [
    { doc: '- [ ] one\n', lead: [0, 6], body: [6, 9] },
    { doc: '- one\n', lead: [0, 2], body: [2, 5] },
    { doc: '1. one\n', lead: [0, 3], body: [3, 6] },
  ]) {
    const found = describe(item.doc);
    assert.ok(
      has(found, 'line', 'cm-np-list-line', 0, 0),
      `${item.doc} has no row`,
    );
    assert.ok(
      has(found, 'mark', 'cm-np-list-lead', item.lead[0], item.lead[1]),
      `${item.doc} has no lead`,
    );
    assert.ok(
      has(found, 'mark', 'cm-np-list-body', item.body[0], item.body[1]),
      `${item.doc} has no body`,
    );
  }
});

await test('a drawn marker at the start of a line sits inside the lead', () => {
  // The defect this covers: a top level ordered label starts where the lead
  // starts, and a lead that was not inclusive at its start sorted after the
  // widget, so the label stood outside the lead cell and broke over two
  // lines. The browser draws what the order of the set states.
  for (const doc of ['1. one\n', '- one\n']) {
    const state = stateOf(doc);
    const built = buildPreview(state, [{ from: 0, to: state.doc.length }], {
      from: state.doc.length,
      to: state.doc.length,
    });
    // The view orders the ranges that start at one place by their side, so
    // the side states which one opens first.
    const sides: Record<string, number> = {};
    eachDecoration(built, 0, 0, (from, _to, value) => {
      if (from !== 0) return;
      const spec: unknown = value.spec;
      const name = specWidget(spec) ?? specClass(spec) ?? 'hide';
      sides[name.endsWith('Widget') ? 'widget' : name] = value.startSide;
    });
    const lead = sides['cm-np-list-lead'];
    const widget = sides.widget;
    assert.ok(lead !== undefined && widget !== undefined, `${doc} lost one`);
    if (lead !== undefined && widget !== undefined)
      assert.ok(lead < widget, `${doc} draws its marker outside the lead`);
  }
});

await test('a nested item uses the list indent while its marker is drawn', () => {
  const doc = '- one\n  - [ ] two\n';
  const found = describe(doc);
  assert.ok(has(found, 'line', 'cm-np-list-line', 6, 6));
  assert.ok(has(found, 'mark', 'cm-np-list-lead', 6, 14));
  assert.ok(has(found, 'mark', 'cm-np-list-body', 14, 17));
  assert.equal(visibleText(doc), 'one\ntwo\n');
  assert.equal(visibleText(doc, { from: 6, to: 17 }), 'one\ntwo\n');
  assert.equal(visibleText(doc, { from: 13, to: 17 }), 'one\n- [ ]two\n');
});

await test('the line of a nested item carries the depth of its indent', () => {
  const state = stateOf('- one\n  - [ ] two\n    - [ ] \n');
  const built = buildPreview(state, [{ from: 0, to: state.doc.length }], {
    from: 0,
    to: 0,
  });
  const styles: [number, unknown][] = [];
  eachDecoration(built, 0, state.doc.length, (from, to, value) => {
    const style: unknown = value.spec.attributes?.style;
    if (from === to && style !== undefined) styles.push([from, style]);
  });
  assert.deepEqual(styles, [
    [6, '--cm-np-list-depth: 1'],
    [18, '--cm-np-list-depth: 2'],
  ]);
});

await test('only the marker line of an item is a row', () => {
  // A later line of the same item already carries its indentation in the
  // source, so it stays an ordinary line and nothing moves it twice.
  const rows = describe('- one\n  two\n').filter(
    (item) => item.kind === 'line' && item.value === 'cm-np-list-line',
  );
  assert.deepEqual(
    rows.map((row) => row.from),
    [0],
  );
});

await test('loose tasks use the regular gap within the same list', () => {
  const doc = '- [x] Parent\n  - [x] Child\n\n- [ ] Next\n\n* [ ] New list\n';
  const between = doc.indexOf('\n\n') + 1;
  const separators = (selection?: {
    from: number;
    to: number;
    caret?: number;
  }) =>
    describe(doc, selection)
      .filter((item) => item.value === 'cm-np-task-separator')
      .map((item) => item.from);
  assert.deepEqual(separators(), [between]);
  assert.deepEqual(separators({ from: between, to: between }), []);
  assert.deepEqual(separators({ from: 0, to: doc.length }), [between]);
  // A line that the caret opened stays open while a range grows from it.
  const grown = { from: between, to: between + 1, caret: between };
  assert.deepEqual(separators(grown), []);
});

await test('each quote mark of a line hangs in a place of its own', () => {
  const placesOf = (doc: string): readonly string[] => {
    const state = stateOf(doc);
    const { decorations } = buildPreview(state, [{ from: 0, to: doc.length }], {
      from: doc.length,
      to: doc.length,
    });
    const places: string[] = [];
    decorations.between(0, doc.length, (_from, _to, { spec }) => {
      const style: unknown = spec.attributes?.style;
      if (typeof style === 'string' && style.includes('--cm-np-quote-after'))
        places.push(style.replaceAll(/[^\d;]/g, ''));
    });
    return places;
  };
  assert.deepEqual(placesOf('> > a'), ['1;0', '0;0']);
  assert.deepEqual(placesOf('> - > a'), ['1;0', '0;1']);
  assert.deepEqual(placesOf('> 1. > > a'), ['2;0', '1;1', '0;1']);
  assert.deepEqual(placesOf('> - a > b'), ['0;0']);
});

await test('sibling nested task lists keep their separator', () => {
  const doc = '- Parent\n  - [x] Done\n\n  * [ ] New\n';
  const found = describe(doc);
  assert.ok(!has(found, 'line', 'cm-np-task-separator'));
});

await test('an item with no text holds its caret in the body', () => {
  // The defect this covers: an empty item had the lead alone, so the browser
  // drew its caret on the edge of the box and not where the text starts.
  for (const item of [
    { doc: '- [ ] \n', gap: [5, 6] },
    { doc: '- [x]   \n', gap: [5, 8] },
    { doc: '  - [ ] \n', gap: [7, 8] },
    { doc: '- \n', gap: [1, 2] },
    { doc: '1. \n', gap: [2, 3] },
  ]) {
    const [from = 0, to = 0] = item.gap;
    const found = describe(item.doc, { from: to, to });
    assert.ok(
      has(found, 'mark', 'cm-np-list-lead', 0, from),
      `${item.doc} has no lead before its gap`,
    );
    assert.ok(
      has(found, 'mark', 'cm-np-list-body', from, to),
      `${item.doc} has no body at its caret`,
    );
  }
});

await test('a marker with no gap after it grows no body', () => {
  const found = describe('-\n');
  assert.ok(has(found, 'mark', 'cm-np-list-lead', 0, 1));
  assert.ok(!has(found, 'mark', 'cm-np-list-body'));
});

await test('a task marker becomes a checkbox that carries its own position', () => {
  const doc = '- [ ] one\n- [x] two\n';
  const found = describe(doc);
  const boxes = found.filter(
    (item) => item.kind === 'widget' && item.value === 'TaskCheckboxWidget',
  );
  assert.deepEqual(
    boxes.map((box) => [box.from, box.to]),
    [
      [2, 5],
      [12, 15],
    ],
  );
  assert.deepEqual(
    structureOf(doc).filter((item) => item.kind === 'task'),
    [
      { kind: 'task', checked: false },
      { kind: 'task', checked: true },
    ],
  );
});

await test('completed task text includes continuation lines but excludes child tasks', () => {
  const doc = '- [x] **done**\n  continued\n  - [ ] child\n- [ ] adjacent\n';
  const completed = describe(doc).filter(
    (item) => item.value === 'cm-np-task-done',
  );
  assert.deepEqual(completed, [
    {
      from: 5,
      to: doc.indexOf('\n  -'),
      kind: 'mark',
      value: 'cm-np-task-done',
    },
  ]);
});

await test('completed task styling follows both marker cases and clears when unchecked', () => {
  for (const marker of ['x', 'X', ' ']) {
    const doc = `- [${marker}] done\n`;
    for (const caret of [0, 3, 8]) {
      assert.equal(
        has(
          describe(doc, { from: caret, to: caret }),
          'mark',
          'cm-np-task-done',
        ),
        marker !== ' ',
      );
    }
  }
});

await test('a task box stays a box while its own line is edited', () => {
  // The defect this covers: a caret on the line turned the box back into
  // `- [ ]`, so the one moment a person wants to tick an item was the one
  // moment the control was gone.
  const doc = '- [ ] one\n- [x] two\n';
  for (const caret of [0, 3, 6, 9]) {
    const found = describe(doc, { from: caret, to: caret });
    const boxes = found.filter(
      (item) => item.kind === 'widget' && item.value === 'TaskCheckboxWidget',
    );
    assert.deepEqual(
      boxes.map((box) => [box.from, box.to]),
      [
        [2, 5],
        [12, 15],
      ],
      `the caret at ${String(caret)} lost a task box`,
    );
    // The bullet of the item stays hidden as well, so the line never shows a
    // stray marker next to the box.
    assert.ok(has(found, 'hide', '', 0, 1));
  }
});

await test('an ordered task shows one marker and keeps the following count', () => {
  const doc = '9. [ ] one\n1. two\n';
  const found = describe(doc);
  assert.ok(has(found, 'hide', '', 0, 2));
  assert.ok(has(found, 'widget', 'TaskCheckboxWidget', 3, 6));
  assert.deepEqual(orderedLabels(doc), ['10.']);
});

await test('a bullet is drawn at every caret on its line', () => {
  // The editor draws a bullet the way it draws a task box, so a caret on the
  // line never turns the dot back into `-`.
  const doc = '- one\n';
  for (const caret of [0, 1, 2, 5]) {
    const found = describe(doc, { from: caret, to: caret });
    assert.ok(
      has(found, 'widget', 'BulletWidget', 0, 1),
      `the caret at ${String(caret)} lost the bullet`,
    );
    assert.ok(!has(found, 'mark', 'cm-np-marker', 0, 1));
  }
});

await test('a bullet is drawn only once a space follows it', () => {
  // A lone `-` is an empty item to CommonMark, and still the character a
  // person just typed, so it stays that character until the space arrives.
  const lone = describe('-\n', { from: 1, to: 1 });
  assert.ok(!has(lone, 'widget', 'BulletWidget'));
  assert.ok(!has(lone, 'hide', '', 0, 1));
  assert.ok(!has(lone, 'mark', 'cm-np-marker', 0, 1));
  assert.ok(
    has(describe('- \n', { from: 2, to: 2 }), 'widget', 'BulletWidget', 0, 1),
  );
});

await test('a range that ends inside a drawn marker shows its source', () => {
  const task = 'a\n- [ ] one\n';
  for (const range of [
    { from: 0, to: 6 },
    { from: 7, to: 11 },
    { from: 3, to: 4 },
  ]) {
    const found = describe(task, range);
    assert.ok(
      !found.some((item) => item.value === 'TaskCheckboxWidget'),
      `the range ${JSON.stringify(range)} kept the box`,
    );
    assert.ok(has(found, 'mark', 'cm-np-marker', 2, 3));
    assert.ok(has(found, 'mark', 'cm-np-marker', 4, 7));
  }
  const bullet = describe('- one\n', { from: 1, to: 5 });
  assert.ok(has(bullet, 'mark', 'cm-np-marker', 0, 1));
  assert.ok(!has(bullet, 'widget', 'BulletWidget'));
});

await test('a range that covers or stops at a drawn marker keeps it drawn', () => {
  const doc = 'a\n- [ ] one\n';
  // The whole note, the whole item, the text of the item alone, and the line
  // above with its line break.
  for (const range of [
    { from: 0, to: doc.length },
    { from: 2, to: 11 },
    { from: 8, to: 11 },
    { from: 0, to: 2 },
  ]) {
    const found = describe(doc, range);
    assert.ok(has(found, 'widget', 'TaskCheckboxWidget', 4, 7));
    assert.ok(has(found, 'hide', '', 2, 3));
  }
});

await test('a link says whether a plain click on it opens it', () => {
  // A plain click on a link opens it, and the pointer over it says so. A link
  // the selection touches shows its source instead, so the person is editing
  // that link and a click there places the caret. One class carries that fact
  // to the theme, from the same reveal rule that shows the source, so the
  // cursor and the click cannot disagree.
  const doc = 'see [label](https://example.com) here\n';
  assert.ok(has(describe(doc), 'mark', 'cm-np-link', 4, 32));
  assert.ok(!has(describe(doc), 'mark', 'cm-np-link-open'));
  const edited = describe(doc, { from: 8, to: 8 });
  assert.ok(has(edited, 'mark', 'cm-np-link-open', 4, 32));
});

await test('an autolink and a bare address open the same way', () => {
  // The grammar names three link shapes, and a person reads all three as a
  // link, so all three carry the one class that states it.
  assert.ok(
    has(describe('see <https://example.com> here\n'), 'mark', 'cm-np-link'),
  );
  assert.ok(
    has(
      describe('see https://example.com here\n'),
      'mark',
      'cm-np-link',
      4,
      23,
    ),
  );
});

await test('a fenced block keeps its info string and dims its fences', () => {
  const doc = '```ts\nconst a = 1;\n```\n';
  const found = describe(doc);
  assert.ok(has(found, 'mark', 'cm-np-code-info', 3, 5));
  assert.ok(has(found, 'mark', 'cm-np-marker', 0, 3));
  assert.ok(has(found, 'line', 'cm-np-code-block-line'));
  assert.deepEqual(structureOf(doc), [{ kind: 'code-block', info: 'ts' }]);
});

await test('an indented code block is reported and styled', () => {
  const doc = 'text\n\n    indented\n';
  assert.ok(has(describe(doc), 'line', 'cm-np-code-block-line'));
  assert.deepEqual(structureOf(doc), [{ kind: 'code-block', info: '' }]);
});

await test('a hash inside a fence is code and never a heading', () => {
  const doc = '```\n# not a heading\n```\n';
  assert.deepEqual(
    structureOf(doc).filter((item) => item.kind === 'heading'),
    [],
  );
});

await test('a heading uses the visible labels of wiki links', () => {
  assert.deepEqual(
    structureOf('# Review [[Meeting notes|the meeting]] and [[Next steps]]\n'),
    [{ kind: 'heading', level: 1, text: 'Review the meeting and Next steps' }],
  );
});

await test('nested quotes nest and each level gets a bar', () => {
  const doc = '> outer\n>\n> > inner\n';
  const found = describe(doc);
  assert.ok(has(found, 'line', 'cm-np-quote-1'));
  assert.ok(has(found, 'line', 'cm-np-quote-2'));
  assert.deepEqual(
    structureOf(doc).filter((item) => item.kind === 'quote'),
    [
      { kind: 'quote', depth: 1, tone: null },
      { kind: 'quote', depth: 2, tone: null },
    ],
  );
  assert.equal(visibleText(doc), 'outer\n\ninner\n');
});

await test('a table is a grid: its separators never show, its columns align', () => {
  const doc = '| a | b | c |\n| :- | :-: | -: |\n| 1 | 2 | 3 |\n';
  const found = describe(doc);
  assert.ok(has(found, 'line', 'cm-np-table-line'));
  assert.ok(has(found, 'mark', 'cm-np-table-head'));
  assert.ok(has(found, 'mark', 'cm-np-align-left'));
  assert.ok(has(found, 'mark', 'cm-np-align-center'));
  assert.ok(has(found, 'mark', 'cm-np-align-right'));
  // The cells draw the outline, so neither a separator nor the delimiter row is
  // on the screen. Every cell keeps its text, so a cell is edited where it
  // stands, and its padding never shows.
  assert.ok(!found.some((item) => item.value.includes('cm-np-table-pipe')));
  assert.equal(visibleText(doc), 'abc\n\n123\n');
  assert.deepEqual(structureOf(doc), [{ kind: 'table', rows: 2, columns: 3 }]);
});

await test('the delimiter row stays hidden under the selection', () => {
  // The caret never stands on the delimiter row, and a selection that
  // crosses it does not bring the dashes back.
  const doc = '| a | b |\n| :- | -: |\n| 1 | 2 |\n';
  const onTheRow = doc.indexOf('| :-') + 3;
  assert.equal(
    visibleText(doc, { from: onTheRow, to: onTheRow }),
    visibleText(doc),
  );
  assert.ok(
    has(
      describe(doc, { from: onTheRow, to: onTheRow }),
      'line',
      'cm-np-table-closed',
    ),
  );
});

await test('a separator stays hidden on the row of the caret', () => {
  const doc = '| a | b |\n| :- | -: |\n| 1 | 2 |\n';
  const onFirstRow = doc.indexOf('| a') + 3;
  const firstRow = visibleText(doc, { from: onFirstRow, to: onFirstRow }).split(
    '\n',
  )[0];
  assert.equal(firstRow, 'ab');
});

await test('every row of a table carries one box for each column', () => {
  // The columns line up only when each row is cut into the same number of
  // cells. A cell holds its padding spaces, so no text of a row sits outside
  // a cell.
  const doc = '| a | bbbb |\n| :- | ---: |\n| cc |  d  |\n';
  const found = describe(doc);
  const boxes = (from: number, to: number): number =>
    found.filter(
      (item) =>
        item.kind === 'mark' &&
        item.from >= from &&
        item.to <= to &&
        item.value
          .split(' ')
          .some(
            (name) =>
              name === 'cm-np-table-head' || name === 'cm-np-table-cell',
          ),
    ).length;
  const header = doc.indexOf('\n');
  const delimiter = doc.indexOf('\n', header + 1);
  const row = doc.indexOf('\n', delimiter + 1);
  assert.equal(boxes(0, header), 2);
  assert.equal(boxes(header + 1, delimiter), 0);
  assert.equal(boxes(delimiter + 1, row), 2);
});

await test('every separator of a row is a gap cell that wraps it', () => {
  // Regression: a hidden separator left a loose node between two cells, the
  // browser wrapped it in an anonymous cell, and after a column moved some
  // rows split those cells and stopped lining up. A row now holds only
  // cells: a gap, a cell, a gap, and so on, with no hole between them.
  const doc = '| a | bb |\n| --- | --- |\n| c | d |\n';
  const header = doc.indexOf('\n');
  const row = describe(doc)
    .filter((item) => item.kind === 'mark' && item.to <= header)
    .sort((left, right) => left.from - right.from);
  assert.deepEqual(
    row.map((item) => [doc.slice(item.from, item.to), item.value]),
    [
      ['|', 'cm-np-table-gap'],
      [' a ', 'cm-np-table-head'],
      ['|', 'cm-np-table-gap'],
      [' bb ', 'cm-np-table-head'],
      ['|', 'cm-np-table-gap'],
    ],
  );
  // The gap opens before the hidden range of the same separator, so the
  // hidden node lands inside the gap and not beside it.
  const state = stateOf(doc);
  const sides: Record<string, number> = {};
  const built = buildPreview(state, [{ from: 0, to: state.doc.length }], {
    from: doc.length,
    to: doc.length,
  });
  eachDecoration(built, 0, 1, (from, to, value) => {
    if (from === 0 && to === 1)
      sides[specClass(value.spec) ?? 'hide'] = value.startSide;
  });
  const gap = sides['cm-np-table-gap'];
  const hidden = sides.hide;
  assert.ok(gap !== undefined && hidden !== undefined);
  if (gap !== undefined && hidden !== undefined) assert.ok(gap < hidden);
});

await test('a cell shows its text and not the padding of the source', () => {
  // The writer pads every cell of a column to one width, and a cell that showed
  // those spaces was as wide as the longest cell of its column, so a short
  // column took the width of a long one.
  const doc =
    '| Task           | Who |\n| -------------- | --- |\n| Write a design | Sam |\n';
  assert.equal(visibleText(doc), 'TaskWho\n\nWrite a designSam\n');
  // Regression: the hidden padding rendered beside the cell and not in it,
  // the browser wrapped that loose node in an anonymous cell, and the cell
  // took the width of a column of its own. The cell opens before the hidden
  // padding at its start and closes after the hidden padding at its end.
  const state = stateOf(doc);
  const end = doc.indexOf('|', 1);
  const sides: Record<string, { start: number; end: number }> = {};
  const built = buildPreview(state, [{ from: 0, to: state.doc.length }], {
    from: doc.length,
    to: doc.length,
  });
  eachDecoration(built, 0, end, (from, to, value) => {
    const name = specClass(value.spec) ?? 'hide';
    if (from === 1 && to === end)
      sides[name] = { start: value.startSide, end: value.endSide };
    if (name === 'hide' && from === 1)
      sides.lead = { start: value.startSide, end: value.endSide };
    if (name === 'hide' && to === end)
      sides.tail = { start: value.startSide, end: value.endSide };
  });
  const cell = sides['cm-np-table-head'];
  const lead = sides.lead;
  const tail = sides.tail;
  assert.ok(cell !== undefined && lead !== undefined && tail !== undefined);
  if (cell !== undefined && lead !== undefined && tail !== undefined) {
    assert.ok(cell.start < lead.start);
    assert.ok(cell.end > tail.end);
  }
});

await test('a space typed at the end of a cell stays on the screen', () => {
  // A space at the end of the text is padding until the next letter. It
  // stays while the caret stands after it, so the caret does not seem to
  // swallow it.
  const doc = '| a  | b   |\n| --- | --- |\n| 1   | 2   |\n';
  const afterSpace = doc.indexOf('a') + 2;
  assert.equal(
    visibleText(doc, { from: afterSpace, to: afterSpace }).split('\n')[0],
    'a b',
  );
  // A space after the caret is padding and stays hidden.
  const afterA = doc.indexOf('a') + 1;
  assert.equal(
    visibleText(doc, { from: afterA, to: afterA }).split('\n')[0],
    'ab',
  );
});

await test('an empty cell keeps one space after the place of its caret', () => {
  // A cell with no text would hold no line box, and a row of empty cells
  // would lose its height. The space it keeps stands after the caret, so the
  // caret of an empty cell starts where the text of every other cell starts.
  const doc = '| a   | b   |\n| --- | --- |\n|     | 2   |\n';
  const row = doc.lastIndexOf('|     |');
  assert.equal(visibleText(doc).split('\n')[2], ' 2');
  const hidden = describe(doc)
    .filter(
      (item) => item.kind === 'hide' && item.from > row && item.to <= row + 6,
    )
    .sort((left, right) => left.from - right.from);
  assert.deepEqual(
    hidden.map((item) => [item.from - row, item.to - row]),
    [
      [1, 2],
      [3, 6],
    ],
  );
});

await test('the cell that holds the caret is the active cell', () => {
  const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |\n';
  const inTwo = doc.indexOf('2') + 1;
  const active = describe(doc, { from: inTwo, to: inTwo }).filter((item) =>
    item.value.includes('cm-np-table-active'),
  );
  assert.equal(active.length, 1);
  assert.equal(doc.slice(active[0]?.from, active[0]?.to).trim(), '2');
  // A range marks no single cell, because it is not one place to write.
  const range = describe(doc, { from: doc.indexOf('1'), to: inTwo });
  assert.ok(!range.some((item) => item.value.includes('cm-np-table-active')));
});

await test('an escaped pipe in a cell shows as a pipe', () => {
  const doc = '| a \\| b | c |\n| --- | --- |\n| 1 | 2 |\n';
  assert.equal(visibleText(doc).split('\n')[0], 'a | bc');
  // The backslash comes back under the selection, so the source stays
  // editable.
  const onEscape = doc.indexOf('\\') + 1;
  assert.equal(
    visibleText(doc, { from: onEscape, to: onEscape }).split('\n')[0],
    'a \\| bc',
  );
});

await test('a table row without edge separators keeps its two cells', () => {
  const doc = 'a | b\n--- | ---\n1 | 2\n';
  const found = describe(doc);
  const cells = found.filter(
    (item) => item.kind === 'mark' && item.value.startsWith('cm-np-table-head'),
  );
  assert.equal(cells.length, 2);
  assert.equal(visibleText(doc), 'ab\n\n12\n');
});

await test('the delimiter row is cut at every separator', () => {
  assert.deepEqual(delimiterRowParts('| :- |', 10), [
    { from: 10, to: 11, pipe: true },
    { from: 11, to: 15, pipe: false },
    { from: 15, to: 16, pipe: true },
  ]);
  assert.deepEqual(delimiterRowParts('---', 0), [
    { from: 0, to: 3, pipe: false },
  ]);
});

await test('the alignment reader follows the delimiter row', () => {
  assert.deepEqual(tableAlignments('| :- | :-: | -: | --- |'), [
    'left',
    'center',
    'right',
    null,
  ]);
});

await test('a footnote reference and its definition are drawn as a footnote', () => {
  // The defect this covers: a footnote showed as raw `[^n]` text in the
  // editor and as a real footnote on the published page.
  const doc = 'text[^one] more\n\n[^one]: the note\n';
  const found = describe(doc);
  // The label is the raised mark, and the brackets leave the screen.
  assert.ok(has(found, 'mark', 'cm-np-footnote', 6, 9));
  assert.ok(has(found, 'mark', 'cm-np-footnote', 19, 22));
  assert.ok(has(found, 'line', 'cm-np-footnote-definition', 17, 17));
  assert.equal(visibleText(doc), 'textone more\n\none the note\n');
});

await test('a footnote shows its source under the selection', () => {
  const doc = 'text[^one] more\n\n[^one]: the note\n';
  // A caret inside the reference shows its brackets, dimmed.
  assert.equal(
    visibleText(doc, { from: 7, to: 7 }),
    'text[^one] more\n\none the note\n',
  );
  assert.ok(
    has(describe(doc, { from: 7, to: 7 }), 'mark', 'cm-np-marker', 4, 6),
  );
  // A caret on the line of the definition shows its marker.
  assert.equal(
    visibleText(doc, { from: 25, to: 25 }),
    'textone more\n\n[^one]: the note\n',
  );
});

await test('a reference to a label that the note does not define stays text', () => {
  const doc = 'text[^none] more\n\n[^one]: the note\n';
  const found = describe(doc);
  assert.ok(!has(found, 'mark', 'cm-np-footnote', 6, 10));
  assert.ok(visibleText(doc).startsWith('text[^none] more'));
  // A label matches its definition in any case, as GFM reads it.
  const upper = 'text[^ONE] more\n\n[^one]: the note\n';
  assert.ok(has(describe(upper), 'mark', 'cm-np-footnote', 6, 9));
});

await test('a reference of a long note is a footnote before the parse reaches its definition', (t) => {
  // The clock stands still, so the first parse always reads the first screen.
  t.mock.method(Date, 'now', () => 0);
  // The defect this covers: a view parses a long note in slices, and the
  // definitions at its end were unknown, so every reference stayed raw text.
  const filler = Array.from(
    { length: 2000 },
    (_, index) => `Paragraph ${String(index)} of a long note.`,
  ).join('\n\n');
  const doc = `A claim[^1] at the top.\n\n${filler}\n\n[^1]: The note at the end.\n`;
  const partial = EditorState.create({
    doc,
    extensions: [noteMarkdown({ headless: true })],
  });
  assert.ok(
    syntaxTree(partial).length < doc.length,
    'the test needs a tree that stops before the end',
  );
  function marks(state: EditorState): Described[] {
    const found: Described[] = [];
    buildPreview(state, [{ from: 0, to: 30 }], {
      from: 30,
      to: 30,
    }).decorations.between(0, 30, (from, to, value) => {
      const className = specClass(value.spec);
      if (className !== null)
        found.push({ from, to, kind: 'mark', value: className });
    });
    return found;
  }
  assert.ok(has(marks(partial), 'mark', 'cm-np-footnote', 9, 10));
  // The whole tree still finds the definition at the end.
  assert.ok(has(marks(parsedWhole(partial)), 'mark', 'cm-np-footnote', 9, 10));
  // A label that the whole note does not define goes back to its text.
  const undefinedDoc = doc.replace('[^1]: The note', 'The note');
  assert.ok(
    !has(
      marks(
        parsedWhole(
          EditorState.create({
            doc: undefinedDoc,
            extensions: [noteMarkdown({ headless: true })],
          }),
        ),
      ),
      'mark',
      'cm-np-footnote',
      9,
      10,
    ),
  );
});

await test('a footnote reports its label and its own structure', () => {
  const doc =
    'Ref[^a] and [^B].\n\n[^a]: # A heading in a note\n\n[^b]: One\n\n    - item\n';
  assert.deepEqual(structureOf(doc), [
    { kind: 'footnote-reference', label: 'a' },
    { kind: 'footnote-reference', label: 'b' },
    {
      kind: 'footnote-definition',
      label: 'a',
      structure: [{ kind: 'heading', level: 1, text: 'A heading in a note' }],
    },
    {
      kind: 'footnote-definition',
      label: 'b',
      structure: [{ kind: 'list-item', depth: 1, ordered: false, value: null }],
    },
  ]);
});

await test('a hard break and raw HTML keep their source', () => {
  const doc = 'one  \ntwo\n\n<div>raw</div>\n';
  const found = describe(doc);
  assert.ok(has(found, 'mark', 'cm-np-hard-break'));
  assert.ok(has(found, 'mark', 'cm-np-html'));
  assert.equal(visibleText(doc), doc);
});

await test('an inline HTML element draws its text and hides its tags', () => {
  // Issue 235. The editor showed `<kbd>` and `<sub>` as source in the code
  // colour while the published page draws them, so the preview draws the same
  // inline elements between their two tags.
  const doc = 'Press <kbd>Ctrl</kbd>, H<sub>2</sub>O and <mark>this</mark>.\n';
  const found = describe(doc);
  const at = (text: string): number => doc.indexOf(text);
  assert.ok(has(found, 'mark', 'cm-np-html-kbd', at('Ctrl'), at('</kbd>')));
  assert.ok(has(found, 'mark', 'cm-np-html-sub', at('2</sub>'), at('</sub>')));
  assert.ok(has(found, 'mark', 'cm-np-html-mark', at('this'), at('</mark>')));
  assert.equal(visibleText(doc), 'Press Ctrl, H2O and this.\n');
  assert.ok(!has(found, 'mark', 'cm-np-html'));
});

await test('an inline HTML element shows its tags while the selection touches it', () => {
  const doc = 'Press <kbd>Ctrl</kbd> now.\n';
  const inside = doc.indexOf('Ctrl') + 1;
  const found = describe(doc, { from: inside, to: inside });
  assert.ok(has(found, 'mark', 'cm-np-html-kbd'));
  assert.ok(has(found, 'mark', 'cm-np-html', doc.indexOf('<kbd>')));
  assert.equal(visibleText(doc, { from: inside, to: inside }), doc);
});

await test('a tag with no partner, an attribute or a block stays source', () => {
  for (const doc of [
    'An open <kbd>key with no end.\n',
    'A <kbd class="x">key</kbd> with an attribute.\n',
    'A line<br>break.\n',
    '<details>\n<summary>Title</summary>\n</details>\n',
    'Nested <kbd><kbd>K</kbd> and more.\n',
  ]) {
    const found = describe(doc);
    assert.ok(has(found, 'mark', 'cm-np-html'), doc);
    assert.equal(
      found.filter((item) => item.kind === 'hide').length,
      doc.startsWith('Nested') ? 2 : 0,
      doc,
    );
  }
});

await test('the tags of an HTML block are quiet marks and its words are text', () => {
  // The audit of 2026-10-02 found the tags of a `<details>` block in the
  // colour of code. A tag reads as a quiet mark now, and the words between the
  // tags take no mark at all, so they read as the text of the note.
  const doc = '<details>\n<summary>Folded title</summary>\n</details>\n';
  const found = describe(doc);
  for (const tag of ['<details>', '<summary>', '</summary>', '</details>']) {
    const from = doc.indexOf(tag);
    assert.ok(has(found, 'mark', 'cm-np-html', from, from + tag.length), tag);
  }
  const words = doc.indexOf('Folded title');
  assert.ok(
    !found.some(
      (item) =>
        item.value === 'cm-np-html' && item.from <= words && item.to > words,
    ),
  );
  assert.equal(visibleText(doc), doc);
});

await test('a code block names its first and its last line', () => {
  // The editor drew a code block with no top, no bottom and no radius: the
  // edge classes missed the theme. The fence lines stay on the screen, so
  // the opening fence starts the card and the closing fence ends it.
  const doc = 'Text\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n\nAfter\n';
  const fenceOpen = doc.indexOf('```ts');
  const lastCode = doc.indexOf('const b');
  const fenceClose = doc.lastIndexOf('```');
  for (const found of [
    describe(doc),
    describe(doc, { from: lastCode, to: lastCode }),
  ]) {
    assert.ok(
      has(found, 'line', 'cm-np-code-block-open', fenceOpen, fenceOpen),
    );
    assert.ok(
      has(found, 'line', 'cm-np-code-block-close', fenceClose, fenceClose),
    );
    assert.ok(
      !has(found, 'line', 'cm-np-code-block-close', lastCode, lastCode),
    );
    assert.ok(!has(found, 'line', 'cm-np-code-block-bar'));
  }
});

await test('the fence lines of a block are quiet until the caret is on them', () => {
  const doc = 'Text\n\n```ts\nconst a = 1;\n```\n\nAfter\n';
  const open = doc.indexOf('```ts');
  const code = doc.indexOf('const a');
  const close = doc.lastIndexOf('```');
  const away = describe(doc);
  assert.ok(has(away, 'line', 'cm-np-code-fence', open, open));
  assert.ok(has(away, 'line', 'cm-np-code-fence', close, close));
  assert.ok(!has(away, 'line', 'cm-np-code-fence', code, code));
  assert.ok(has(away, 'line', 'cm-np-code-fence-quiet', open, open));
  assert.ok(has(away, 'line', 'cm-np-code-fence-quiet', close, close));
  // The language stays a small label on the opening fence.
  assert.ok(has(away, 'mark', 'cm-np-code-info', open + 3, open + 5));
  // The caret in the code keeps both fences quiet.
  const inCode = describe(doc, { from: code, to: code });
  assert.ok(has(inCode, 'line', 'cm-np-code-fence-quiet', open, open));
  assert.ok(has(inCode, 'line', 'cm-np-code-fence-quiet', close, close));
  // The caret on a fence line shows that line fully, and keeps its size, so
  // the text below the block does not move.
  const onOpen = describe(doc, { from: open + 5, to: open + 5 });
  assert.ok(!has(onOpen, 'line', 'cm-np-code-fence-quiet', open, open));
  assert.ok(has(onOpen, 'line', 'cm-np-code-fence', open, open));
  assert.ok(has(onOpen, 'line', 'cm-np-code-fence-quiet', close, close));
  // No range of the block is hidden, so editing and a copy read the source.
  assert.equal(visibleText(doc), doc);
  assert.equal(visibleText(doc, { from: code, to: code }), doc);
});

await test('the focus ring of a code block goes round the whole card', () => {
  // The caret line drew a box of its own that cut across the card.
  const doc = 'Text\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n\nAfter\n';
  const code = doc.indexOf('const b');
  assert.ok(!has(describe(doc), 'line', 'cm-np-code-block-active'));
  const inside = describe(doc, { from: code, to: code });
  for (const at of [
    doc.indexOf('```ts'),
    doc.indexOf('const a'),
    code,
    doc.lastIndexOf('```'),
  ])
    assert.ok(
      has(inside, 'line', 'cm-np-code-block-active', at, at),
      String(at),
    );
  assert.ok(
    !has(
      inside,
      'line',
      'cm-np-code-block-active',
      doc.indexOf('After'),
      doc.indexOf('After'),
    ),
  );
});

await test('an indented block keeps the room of its bar', () => {
  const doc = 'text\n\n    indented\n';
  const start = doc.indexOf('    indented');
  assert.ok(has(describe(doc), 'line', 'cm-np-code-block-bar', start, start));
});

await test('a fence that is still being typed is not a card', () => {
  // Three backticks drew an empty card with a band and a box around the
  // caret, and the card covered every line below the opener.
  const typed = 'Text\n\n```';
  const caret = { from: typed.length, to: typed.length };
  assert.ok(!has(describe(typed, caret), 'line', 'cm-np-code-block-line'));
  assert.equal(visibleText(typed, caret), typed);
  // The opener above older text, with the caret on the opener, leaves that
  // text out of a card until Enter writes the closer.
  const above = 'Text\n\n```ts\nOlder line\n\nMore\n';
  const onOpener = above.indexOf('```ts') + 5;
  assert.ok(
    !has(
      describe(above, { from: onOpener, to: onOpener }),
      'line',
      'cm-np-code-block-line',
    ),
  );
  // An opener with text after the backticks and no line after it stays
  // text, so the caret away never hides that text.
  const lone = 'Text\n\n``` lone words';
  assert.ok(
    !has(describe(lone, { from: 0, to: 0 }), 'line', 'cm-np-code-block-line'),
  );
  assert.equal(visibleText(lone, { from: 0, to: 0 }), lone);
  // A closed fence is a card wherever the caret stands.
  const closed = 'Text\n\n```ts\nconst a = 1;\n```\n';
  const end = closed.indexOf('```ts') + 5;
  assert.ok(
    has(
      describe(closed, { from: end, to: end }),
      'line',
      'cm-np-code-block-line',
    ),
  );
});

await test('typing a fence and Enter opens a card with the caret inside', () => {
  // The flow of issue 517: the backticks alone stay text, Enter on the
  // opener writes the closer, and the card then holds the caret.
  const steps = ['Text\n\n```', 'Text\n\n```t', 'Text\n\n```ts'];
  for (const doc of steps) {
    const caret = { from: doc.length, to: doc.length };
    assert.ok(!has(describe(doc, caret), 'line', 'cm-np-code-block-line'), doc);
    assert.equal(visibleText(doc, caret), doc);
  }
  const typed = steps[steps.length - 1] ?? '';
  const state = stateOf(typed).update({
    selection: { anchor: typed.length },
  }).state;
  const spec = closeFenceSpec(state);
  assert.ok(spec !== null);
  const next = state.update(spec).state;
  const doc = next.doc.toString();
  assert.equal(doc, 'Text\n\n```ts\n\n```');
  const head = next.selection.main.head;
  assert.equal(head, doc.indexOf('```ts') + 6);
  const found = describe(doc, { from: head, to: head });
  for (const at of [doc.indexOf('```ts'), head, doc.lastIndexOf('```')])
    assert.ok(
      has(found, 'line', 'cm-np-code-block-active', at, at),
      String(at),
    );
  assert.ok(has(found, 'line', 'cm-np-code-fence', doc.indexOf('```ts')));
  // The saved text is the Markdown the person typed and nothing more.
  assert.equal(visibleText(doc, { from: head, to: head }), doc);
});

await test('a nested pair of one element draws the outer pair', () => {
  const doc = 'A <b>bold <b>more</b> text</b> end.\n';
  const found = describe(doc);
  assert.ok(
    has(
      found,
      'mark',
      'cm-np-html-b',
      doc.indexOf('bold'),
      doc.lastIndexOf('</b>'),
    ),
  );
  assert.equal(visibleText(doc), 'A bold more text end.\n');
});

await test('an entity is left exactly as written', () => {
  assert.equal(visibleText('five &amp; six\n'), 'five &amp; six\n');
});

await test('the heading level reader knows both heading shapes', () => {
  assert.equal(headingLevel('ATXHeading4'), 4);
  assert.equal(headingLevel('SetextHeading2'), 2);
  assert.equal(headingLevel('Paragraph'), 0);
});

await test('only the visible ranges are walked', () => {
  const doc = Array.from(
    { length: 400 },
    (_, index) => `# heading ${String(index)}`,
  ).join('\n\n');
  const state = stateOf(doc);
  const whole = buildPreview(state, [{ from: 0, to: state.doc.length }], {
    from: 0,
    to: 0,
  });
  const window = buildPreview(state, [{ from: 0, to: 200 }], {
    from: 0,
    to: 0,
  });
  assert.ok(window.visited < whole.visited / 4);
  assert.ok(window.structure.length < whole.structure.length);
});

await test('a long document costs a bounded number of tree visits', () => {
  // Five thousand lines of ordinary prose and lists. The walk must stay
  // proportional to the tree, so the count is asserted rather than a clock.
  const lines: string[] = [];
  for (let index = 0; index < 1000; index += 1)
    lines.push(
      `## Section ${String(index)}`,
      '',
      'A paragraph with **bold** and `code`.',
      '',
      `- item ${String(index)}`,
      '',
    );
  const doc = lines.join('\n');
  const state = stateOf(doc);
  const built = buildPreview(state, [{ from: 0, to: state.doc.length }], {
    from: 0,
    to: 0,
  });
  assert.equal(state.doc.lines, 6000);
  // Twelve nodes per source line is already generous for this shape.
  assert.ok(
    built.visited < state.doc.lines * 12,
    `visited ${String(built.visited)} nodes`,
  );
  // One screen costs a small fraction of the document.
  const screen = buildPreview(state, [{ from: 0, to: 2000 }], {
    from: 0,
    to: 0,
  });
  assert.ok(
    screen.visited < built.visited / 10,
    `screen ${String(screen.visited)} of ${String(built.visited)}`,
  );
});

await test('a screen with no footnote reference reads no definition of the note', () => {
  // Each new tree walked the blocks of the whole note for footnote
  // definitions, so each key on a long note paid for the whole note. The
  // walk counts in `visited` and runs only for a reference on the screen.
  const lines: string[] = [];
  for (let index = 0; index < 1000; index += 1)
    lines.push(
      `## Section ${String(index)}`,
      '',
      `- item ${String(index)}`,
      '',
    );
  const plain = stateOf(`${lines.join('\n')}\n[^1]: a note\n`);
  const screen = buildPreview(plain, [{ from: 0, to: 2000 }], {
    from: 0,
    to: 0,
  });
  const referenced = stateOf(
    `A claim.[^1]\n\n${lines.join('\n')}\n[^1]: a note\n`,
  );
  const withReference = buildPreview(referenced, [{ from: 0, to: 2000 }], {
    from: 0,
    to: 0,
  });
  assert.ok(
    screen.visited * 4 < withReference.visited,
    `${String(screen.visited)} nodes without a reference, ${String(withReference.visited)} with one`,
  );
});

await test('a block of deep HTML costs what the screen shows', () => {
  // The preview walked the whole HTML tree of a block for each build, so one
  // block of deep HTML cost every tag of it.
  const depth = 20000;
  const doc = `${'<div>\n'.repeat(depth)}x${'</div>'.repeat(depth)}\n`;
  const state = stateOf(doc);
  const away = { from: doc.length, to: doc.length };
  const whole = buildPreview(state, [{ from: 0, to: doc.length }], away);
  const screen = buildPreview(state, [{ from: 0, to: 200 }], away);
  assert.ok(whole.decorations.size > 10000, 'the block holds every tag');
  const marks = screen.decorations.size;
  assert.ok(marks < 100, `${String(marks)} decorations for one screen`);
  assert.ok(screen.visited < 500, `visited ${String(screen.visited)} nodes`);
});

await test('a bare bracket pair with no definition stays plain text', () => {
  // The parser wraps `[word]` in a link node, but CommonMark renders it as
  // text, so hiding its brackets would remove real characters.
  const doc = 'tags: [demo, markdown]\n';
  assert.equal(visibleText(doc), doc);
  assert.ok(!has(describe(doc), 'mark', 'cm-np-link'));
});

await test('a reference link keeps its brackets and is styled', () => {
  const doc = 'a [shown][ref] b\n\n[ref]: /notes/x\n';
  const found = describe(doc);
  assert.ok(has(found, 'mark', 'cm-np-link'));
  assert.ok(has(found, 'line', 'cm-np-link-definition'));
  assert.equal(visibleText(doc), doc);
});

/**
 * Types one string into an empty document, one character at a time.
 *
 * Each step dispatches one transaction and puts the cursor after the typed
 * character, which is what a person typing produces. The callback sees
 * every intermediate state, so a decoration that appears for one keystroke
 * and disappears again cannot hide from the assertion.
 */
function typeInto(
  text: string,
  onStep: (state: EditorState) => void,
): EditorState {
  let state = EditorState.create({
    doc: '',
    extensions: [noteMarkdown({ headless: true }), livePreview()],
  });
  for (const character of text) {
    const at = state.doc.length;
    state = parsedWhole(
      state.update({
        changes: { from: at, insert: character },
        selection: { anchor: at + 1 },
        userEvent: 'input.type',
      }).state,
    );
    onStep(state);
  }
  return state;
}

/** The heading line classes of one state, as `from:class` entries. */
function headingLines(state: EditorState): readonly string[] {
  const built = buildPreview(
    state,
    [{ from: 0, to: state.doc.length }],
    state.selection.main,
  );
  const found: string[] = [];
  built.decorations.between(0, state.doc.length, (from, to, value) => {
    if (from !== to) return;
    const className = specClass(value.spec);
    if (className === null) return;
    if (!className.split(' ').includes('cm-np-heading')) return;
    found.push(`${String(from)}:${className}`);
  });
  return found;
}

await test('typing a second paragraph never resizes the first one', () => {
  // Regression: while the person typed the next line the paragraph above
  // took heading size for one keystroke and returned to paragraph size
  // later. A list and a thematic break both start with the character that
  // ends a setext heading, so both walks pass over that state.
  for (const typed of [
    'Hello\nWorld\n',
    'Hello\n- item\n',
    'Hello\n\n---\n',
    'Hello\n= two\n',
  ])
    typeInto(typed, (state) => {
      assert.deepEqual(
        headingLines(state),
        [],
        `${JSON.stringify(state.doc.toString())} got a heading line`,
      );
    });
});

await test('a setext heading keeps its size while the text line is edited', () => {
  const doc = 'Title\n=====\n';
  assert.ok(has(describe(doc, { from: 2, to: 2 }), 'line', 'cm-np-h1'));
  assert.ok(has(describe(doc), 'line', 'cm-np-h1'));
});

await test('a setext heading keeps its size while the caret visits its underline', () => {
  const title = ['0:cm-np-heading cm-np-h1'];
  const change = (state: EditorState, spec: TransactionSpec) =>
    parsedWhole(state.update(spec).state);
  let state = parsedWhole(
    EditorState.create({
      doc: 'Title\n=====\n',
      extensions: [noteMarkdown({ headless: true }), livePreview()],
    }),
  );
  state = change(state, { selection: { anchor: 11 } });
  assert.deepEqual(headingLines(state), title, 'a visit');
  state = change(state, {
    changes: { from: 10, to: 11 },
    selection: { anchor: 10 },
    userEvent: 'delete.backward',
  });
  assert.deepEqual(headingLines(state), title, 'a shorter underline');
});

await test('a setext heading keeps its size when an edit brings the caret to its underline', () => {
  for (const [name, doc, head, spec] of [
    [
      'Backspace on the line below',
      'Title\n===\n',
      10,
      { changes: { from: 9, to: 10 }, selection: { anchor: 9 } },
    ],
    [
      'Backspace below an underline that ends with a space',
      'Title\n=== \n',
      11,
      { changes: { from: 10, to: 11 }, selection: { anchor: 10 } },
    ],
    [
      'Backspace after the space of an underline',
      'Title\n=== ',
      10,
      { changes: { from: 9, to: 10 }, selection: { anchor: 9 } },
    ],
    [
      'a delete from the underline to a later line',
      'Title\n===\nMore\n',
      14,
      { changes: { from: 8, to: 14 }, selection: { anchor: 8 } },
    ],
  ] as const) {
    let state = parsedWhole(
      EditorState.create({
        doc,
        selection: { anchor: head },
        extensions: [noteMarkdown({ headless: true }), livePreview()],
      }),
    );
    state = parsedWhole(
      state.update({ ...spec, userEvent: 'delete.backward' }).state,
    );
    assert.deepEqual(headingLines(state), ['0:cm-np-heading cm-np-h1'], name);
  }
});

await test('Enter and Backspace at the end of an underline keep the heading', () => {
  const title = ['0:cm-np-heading cm-np-h1'];
  const typed = typeInto('Title\n===\n', () => undefined);
  assert.deepEqual(headingLines(typed), title, 'Enter');
  const back = parsedWhole(
    typed.update({
      changes: { from: 9, to: 10 },
      selection: { anchor: 9 },
      userEvent: 'delete.backward',
    }).state,
  );
  assert.deepEqual(headingLines(back), title, 'Backspace');
});

await test('a rule typed directly below a paragraph makes no heading while it is typed', () => {
  const typed = typeInto('Title\n---', (state) => {
    assert.deepEqual(headingLines(state), []);
  });
  const left = typed.update({ selection: { anchor: 0 } }).state;
  assert.deepEqual(headingLines(left), ['0:cm-np-heading cm-np-h2']);
});

await test('a pasted heading and an undone edit have the size of a heading at once', () => {
  const title = ['0:cm-np-heading cm-np-h1'];
  for (const [name, doc, insert, userEvent] of [
    ['a paste', '', 'Title\n===', 'input.paste'],
    ['an undo', 'Title\n==', '=', 'undo'],
    ['a remote edit', 'Title\n', '===', undefined],
  ] as const) {
    const state = parsedWhole(
      EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [noteMarkdown({ headless: true }), livePreview()],
      }),
    );
    const end = doc.length + insert.length;
    const next = parsedWhole(
      state.update({
        changes: { from: doc.length, insert },
        selection: { anchor: end },
        ...(userEvent === undefined ? {} : { userEvent }),
      }).state,
    );
    assert.deepEqual(headingLines(next), title, name);
  }
});

await test('a typed underline makes its heading when the caret leaves it', () => {
  const typed = typeInto('Title\n===', (state) => {
    assert.deepEqual(headingLines(state), []);
  });
  const left = typed.update({ selection: { anchor: 0 } }).state;
  assert.deepEqual(headingLines(left), ['0:cm-np-heading cm-np-h1']);
  const back = left.update({ selection: { anchor: 9 } }).state;
  assert.deepEqual(headingLines(back), ['0:cm-np-heading cm-np-h1']);
});

await test('a paste on the typed line shows the heading, and a remote edit above keeps the typing', () => {
  const extend = (text: string, insert: string, at: number, event?: string) => {
    const state = typeInto(text, () => undefined);
    const caret = state.selection.main.head;
    return headingLines(
      parsedWhole(
        state.update({
          changes: { from: at, insert },
          selection: { anchor: caret + insert.length },
          ...(event === undefined ? {} : { userEvent: event }),
        }).state,
      ),
    );
  };
  assert.deepEqual(
    extend('Title\n==', '=', 8, 'input.paste'),
    ['0:cm-np-heading cm-np-h1'],
    'a paste',
  );
  assert.deepEqual(extend('Title\n==', 'My ', 0), [], 'a remote edit above');
});

await test('an undo, a redo and a remote edit of the typed line make no heading above it', () => {
  for (const [name, text, changes, caret, userEvent] of [
    ['undo of a list', 'Para\n- item', { from: 7, to: 11 }, 7, 'undo'],
    ['undo of a rule', 'Para\n---', { from: 7, to: 8 }, 7, 'undo'],
    ['redo of a list', 'Para\n-', { from: 6, insert: ' ' }, 7, 'redo'],
    ['a remote edit', 'Para\n-', { from: 6, insert: '-' }, 6, undefined],
    [
      'remote words at the start',
      'Para\n-',
      { from: 5, insert: '-' },
      7,
      undefined,
    ],
    [
      'a remote line above',
      'Para\n-',
      { from: 5, insert: 'x\n' },
      8,
      undefined,
    ],
  ] as const) {
    const next = typeInto(text, () => undefined).update({
      changes,
      selection: { anchor: caret },
      ...(userEvent === undefined ? {} : { userEvent }),
    }).state;
    assert.deepEqual(headingLines(parsedWhole(next)), [], name);
  }
});

await test('an undo that removes the typed line keeps the heading above it', () => {
  for (const userEvent of ['undo', undefined]) {
    const opened = parsedWhole(
      EditorState.create({
        doc: 'Title\n===',
        selection: { anchor: 9 },
        extensions: [noteMarkdown({ headless: true }), livePreview()],
      }),
    );
    let typed = opened;
    for (const character of '\nMore')
      typed = typed.update({
        ...typed.replaceSelection(character),
        userEvent: 'input.type',
      }).state;
    const next = typed.update({
      changes: { from: 9, to: 14 },
      selection: { anchor: 9 },
      ...(userEvent === undefined ? {} : { userEvent }),
    }).state;
    assert.deepEqual(
      headingLines(parsedWhole(next)),
      ['0:cm-np-heading cm-np-h1'],
      userEvent ?? 'a remote edit',
    );
  }
});

await test('the preview rebuilds when the parser produced more tree', () => {
  const quiet = {
    docChanged: false,
    selectionSet: false,
    viewportChanged: false,
    treeChanged: false,
  };
  assert.equal(previewNeedsRebuild(quiet), false);
  assert.equal(previewNeedsRebuild({ ...quiet, treeChanged: true }), true);
  assert.equal(previewNeedsRebuild({ ...quiet, docChanged: true }), true);
  assert.equal(previewNeedsRebuild({ ...quiet, selectionSet: true }), true);
  assert.equal(previewNeedsRebuild({ ...quiet, viewportChanged: true }), true);
});

await test('an alert quote states its tone and shows its title', () => {
  const doc = '> [!WARNING]\n> Mind the gap.\n';
  const found = describe(doc);
  assert.ok(has(found, 'line', 'cm-np-alert'));
  assert.ok(has(found, 'line', 'cm-np-alert-warning'));
  assert.deepEqual(
    structureOf(doc).filter((item) => item.kind === 'quote'),
    [{ kind: 'quote', depth: 1, tone: 'warning' }],
  );
  // The marker leaves the text. The title widget carries the word, so the
  // visible text of the source is the body alone.
  assert.equal(visibleText(doc), '\nMind the gap.\n');
});

await test('every alert tone reaches its own class', () => {
  for (const tone of ['note', 'tip', 'important', 'warning', 'caution'])
    assert.ok(
      has(
        describe(`> [!${tone.toUpperCase()}]\n> Body.\n`),
        'line',
        `cm-np-alert-${tone}`,
      ),
      tone,
    );
});

await test('a quote that is no alert keeps its first line', () => {
  const doc = '> [!UNKNOWN]\n> Body.\n';
  assert.ok(!has(describe(doc), 'line', 'cm-np-alert'));
  assert.deepEqual(
    structureOf(doc).filter((item) => item.kind === 'quote'),
    [{ kind: 'quote', depth: 1, tone: null }],
  );
});

await test('a table inside a quote carries the inset of that quote', () => {
  const doc = '> | In | Quote |\n> | -- | ----- |\n> | a  | b     |\n';
  const found = describe(doc);
  // A row is a table-row box and takes no padding, so the inset sits on the
  // leading cell of every row.
  assert.ok(has(found, 'mark', 'cm-np-table-lead'));
  assert.ok(has(found, 'mark', 'cm-np-table-quoted-1'));
});

await test('a table at the left edge grows no leading cell', () => {
  const doc = '| A | B |\n| - | - |\n| 1 | 2 |\n';
  assert.ok(!has(describe(doc), 'mark', 'cm-np-table-lead'));
});

await test('a table inside a list item keeps its indentation in a cell', () => {
  const doc = '1. Item\n\n   | A | B |\n   | - | - |\n   | 1 | 2 |\n';
  assert.ok(has(describe(doc), 'mark', 'cm-np-table-lead'));
});

await test('a cell of a line leaves the build only in the layout set', () => {
  // The view draws the layout set outside every other mark, so a cell class
  // in the other set could be split again.
  const doc =
    '- [x] Done task\n  - [ ] Nested\n1. One\n\n> | A | B |\n> | - | - |\n> | 1 | 2 |\n';
  const state = stateOf(doc);
  const built = buildPreview(state, [{ from: 0, to: state.doc.length }], {
    from: doc.length,
    to: doc.length,
  });
  const classesOf = (set: DecorationSet): string[] => {
    const names: string[] = [];
    set.between(0, doc.length, (_from, _to, value) => {
      names.push(...(specClass(value.spec) ?? '').split(' '));
    });
    return names;
  };
  const cells = classesOf(built.layout);
  for (const name of layoutClasses)
    assert.ok(cells.includes(name), `${name} is not in the layout set`);
  for (const name of classesOf(built.decorations))
    assert.ok(!layoutClasses.has(name), `${name} is in the look set`);
});

/** The elements of one drawn line, by the first class of each. */
type DrawnLine = {
  /** The elements directly inside the line, with `text` for a loose node. */
  readonly top: readonly string[];
  /** Every mark element of the line, at any depth. */
  readonly all: readonly string[];
};

/**
 * The elements that a view draws for each line of a document.
 *
 * CodeMirror has no DOM here, so this walks the decoration sources the way
 * `updateDeco` of `@codemirror/view` orders them: every source of
 * `EditorView.decorations` in the order of its precedence, then the sources
 * of `EditorView.outerDecorations` joined into one set. `RangeSet.spans`
 * reports each piece of text and each widget with the marks that wrap it,
 * innermost first, and how many of the outer ones go on from the piece
 * before. A mark that does not go on opens a new element, which is what
 * `ensureMarks` of the view builds.
 *
 * The plugin sources answer through a view that holds the build of the live
 * preview, and the one other plugin, which is the highlighter of the find
 * panel, answers with the find matches of `query`.
 */
function lineElements(
  doc: string,
  query: string | null,
  extensions: readonly Extension[] = [],
): readonly DrawnLine[] {
  const preview = livePreview();
  const state = parsedWhole(
    EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [
        noteMarkdown({ headless: true }),
        preview,
        ...extensions,
        search({ top: true }),
      ],
    }),
  );
  const built = buildPreview(
    state,
    [{ from: 0, to: state.doc.length }],
    state.selection.main,
  );
  const matches: Range<Decoration>[] = [];
  if (query !== null)
    for (
      const cursor = new SearchCursor(state.doc, query);
      !cursor.next().done;
    )
      matches.push(
        Decoration.mark({ class: 'cm-searchMatch' }).range(
          cursor.value.from,
          cursor.value.to,
        ),
      );
  const found = Decoration.set(matches);
  const view = {
    plugin: (plugin: unknown) =>
      plugin === preview ? built : { decorations: found },
  };
  const answer = (
    source: DecorationSet | ((view: EditorView) => DecorationSet),
  ): DecorationSet => {
    if (typeof source !== 'function') return source;
    const value: unknown = Reflect.apply(source, undefined, [view]);
    if (value === built.decorations) return built.decorations;
    if (value === built.layout) return built.layout;
    if (value === found) return found;
    return assert.fail('a source answered a set that this view did not hold');
  };
  const plugins = [
    ...state.facet(EditorView.decorations),
    ...state.facet(EditorView.outerDecorations),
  ].filter((source) => typeof source === 'function');
  assert.equal(plugins.length, 3, 'the preview twice and the highlighter');
  const outer = state.facet(EditorView.outerDecorations).map(answer);
  const sets = [
    ...state.facet(EditorView.decorations).map(answer),
    ...(outer.length > 0 ? [RangeSet.join(outer)] : []),
  ];
  const lines: DrawnLine[] = [];
  for (let number = 1; number <= state.doc.lines; number += 1) {
    const line = state.doc.line(number);
    const top: string[] = [];
    const all: string[] = [];
    /** The open elements from the line inward, as the last child of each. */
    let chain: Decoration[] = [];
    const place = (active: readonly Decoration[], openStart: number): void => {
      let open = openStart;
      for (let index = active.length - 1; index >= 0; index -= 1) {
        const depth = active.length - 1 - index;
        const mark = active[index];
        if (mark === undefined) continue;
        const last = chain[depth];
        if (open > 0 && last !== undefined && last.eq(mark)) {
          open -= 1;
          continue;
        }
        chain = [...chain.slice(0, depth), mark];
        open = 0;
        const name = (specClass(mark.spec) ?? '').split(' ')[0] ?? '';
        all.push(name);
        if (depth === 0) top.push(name);
      }
      if (active.length === 0 && top.at(-1) !== 'text') top.push('text');
      chain = chain.slice(0, active.length);
    };
    RangeSet.spans(sets, line.from, line.to, {
      span: (_from, _to, active, openStart) => {
        place(active, openStart);
      },
      point: (from, to, value, active, openStart) => {
        // A line decoration is a point of no length with no widget.
        if (from === to && specWidget(value.spec) === null) return;
        if (openStart > active.length) return;
        place(active, openStart);
      },
    });
    lines.push({ top, all });
  }
  return lines;
}

/** The two cells of the marker line of a list item. */
const itemRow = ['cm-np-list-lead', 'cm-np-list-body'];

await test('a find match inside a task keeps its line one row of two cells', () => {
  // The defect this covers: the highlighter of the find panel has a lower
  // precedence than the live preview, so its mark wrapped the body cell of a
  // task and split it. Each part became a cell of its own, and the matched
  // word stood in a narrow cell at the right edge, one letter on each line.
  // The match is at the start, in the middle and at the end of the text, in
  // a done task, an open task, a nested task and a plain item.
  const doc = [
    '- [x] Done task',
    '- [ ] task to open',
    '- [ ] Open task here',
    '- Plain task item',
    '  - [ ] Nested task',
    '1. Ordered task',
    '',
  ].join('\n');
  for (const [index, line] of lineElements(doc, 'task').entries())
    if (index < 6)
      assert.deepEqual(line.top, itemRow, `line ${String(index + 1)}`);
});

await test('a find match inside a table cell keeps one cell', () => {
  const doc = '| a task | b |\n| --- | --- |\n| task | c task |\n';
  const row = [
    'cm-np-table-gap',
    'cm-np-table-head',
    'cm-np-table-gap',
    'cm-np-table-head',
    'cm-np-table-gap',
  ];
  const [header, , body] = lineElements(doc, 'task');
  assert.deepEqual(header?.top, row);
  assert.deepEqual(
    body?.top,
    row.map((name) => name.replace('head', 'cell')),
  );
});

await test('a mark that goes on to the next line keeps the body whole', () => {
  // A bold run and a code span can cross the end of the marker line. Such a
  // mark ends after the body, so it sorted outside the body and split it.
  for (const doc of [
    '- [ ] Open **task\n  more** text\n',
    '- [ ] Open `task\n  more` text\n',
  ])
    assert.deepEqual(lineElements(doc, null)[0]?.top, itemRow, doc);
});

await test('a widget at the start of the text of an item stays in the body', () => {
  // A widget sorts before a mark that is not inclusive at its start, so a
  // formula that opened the text stood in a loose cell before the body.
  const doc = '- $$x^2$$ starts the item\n- [ ] $$y$$ and a task\n';
  const lines = lineElements(doc, null, [richWidgets()]);
  assert.deepEqual(lines[0]?.top, itemRow);
  assert.deepEqual(lines[1]?.top, itemRow);
});

await test('a find match inside a code span keeps the span one element', () => {
  // The span draws a box with its own padding, so a match that split it
  // drew three boxes with a gap of padding between them.
  const doc = 'Use `some task here` now\n- [ ] A `task` item\n';
  for (const line of lineElements(doc, 'task').slice(0, 2))
    assert.equal(line.all.filter((name) => name === 'cm-np-code').length, 1);
});

await test('a hidden mark at either edge of a cell stays inside the cell', () => {
  // A hidden range that ends where a cell ends, or starts where it starts,
  // is a node of its own in the line. Outside the cell it was a loose node
  // in the row, and the browser gave it an anonymous cell of its own.
  for (const doc of [
    '- [ ] Ends in **bold**\n',
    '- [ ] Ends in `code`\n',
    '- [ ] Ends in [a link](https://example.com)\n',
    '> - [ ] A task in a quote\n',
    '- **Bold** opens the item\n',
  ])
    assert.deepEqual(lineElements(doc, null)[0]?.top, itemRow, doc);
  const quoted = '> | In | Quote |\n> | -- | ----- |\n> | a  | b     |\n';
  const listed = '1. Item\n\n   | A | B |\n   | - | - |\n   | 1 | 2 |\n';
  const row = [
    'cm-np-table-lead',
    'cm-np-table-gap',
    'cm-np-table-head',
    'cm-np-table-gap',
    'cm-np-table-head',
    'cm-np-table-gap',
  ];
  assert.deepEqual(lineElements(quoted, null)[0]?.top, row, quoted);
  assert.deepEqual(lineElements(listed, null)[2]?.top, row, listed);
});

await test('compact empty cells and mixed edge pipes keep explicit column positions', () => {
  const doc =
    '| a | b | c |\n| :--- | ---: | :---: |\n|x||z|\nx|y|z\n| short |\n| a | b | c | extra |';
  const state = parsedWhole(
    EditorState.create({
      doc,
      extensions: noteMarkdown(),
    }),
  );
  const built = buildPreview(state, [{ from: 0, to: doc.length }], {
    from: doc.length,
    to: doc.length,
  });
  const columns: string[] = [];
  const row = doc.indexOf('|x||z|');
  built.layout.between(row, row + 6, (from, to, value) => {
    if (/cm-np-table-cell/.test(value.spec.class ?? ''))
      columns.push(value.spec.attributes.style);
  });
  assert.deepEqual(
    columns.sort(),
    [2, 3, 4].map((column) => `grid-column: ${String(column)}; grid-row: 1`),
  );
});
