/**
 * The layout invariants of the note surface style.
 *
 * These rules are geometry, not decoration. `.cm-content` is the editable
 * element of CodeMirror, so only padding on that element keeps the empty
 * strip under the last line inside the text. When the padding sits on
 * `.cm-scroller` instead, a click under the last line hits a plain division,
 * no caret is placed, and every keystroke after it is lost.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  contrastRatio,
  derivedValue,
  menuSurfaceStyle,
  mixHexColors,
  themes,
} from '@tidynotebook/ui';
import {
  editorTheme,
  gripPointerQuery,
  noteSurfaceStyle,
} from './editor-theme.ts';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { gutterClassName } from './hanging-source-theme.ts';
import { layoutClasses } from './live-preview/cells.ts';

/** One rule of the surface style, as CodeMirror declares it. */
type SurfaceRule = ReturnType<typeof noteSurfaceStyle>[string];

/** One declaration of a rule, which the test reads as text. */
function text(rule: SurfaceRule, property: string): string {
  const value = rule[property];
  assert.equal(typeof value, 'string', `${property} is not a declaration`);
  return typeof value === 'string' ? value : '';
}

/** One rule of the surface style, or a test failure. */
function rule(selector: string): SurfaceRule {
  const found = noteSurfaceStyle()[selector];
  assert.ok(found !== undefined, `the surface style has no ${selector} rule`);
  return found;
}

await test('editor instances share one style module for each appearance', () => {
  const dark = editorTheme('dark');
  const light = editorTheme('light');
  assert.notEqual(dark, light);
  assert.equal(editorTheme('dark'), dark);
  assert.equal(editorTheme('light'), light);
});

await test('the block padding of the surface sits on the editable element', () => {
  assert.equal(rule('.cm-scroller').paddingBlock, undefined);
  assert.equal(rule('.cm-scroller').padding, undefined);
  assert.equal(rule('.cm-content').paddingBlockEnd, 'calc(var(--spacing) * 6)');
});

await test('the scroller scrolls the note at each width and holds the gutter', () => {
  // The defect this covers: a visible overflow on a phone let the scroller grow
  // to the height of the note, so the end of a long note could not be reached.
  assert.equal(rule('.cm-scroller').overflow, 'auto');
  for (const [name, declarations] of Object.entries(noteSurfaceStyle())) {
    if (name.includes('.cm-scroller') && name !== '.cm-scroller')
      assert.equal(declarations['overflow'], undefined, name);
    if (!name.startsWith('@media')) continue;
    for (const [inner, scroller] of Object.entries(declarations))
      if (
        inner.includes('.cm-scroller') &&
        scroller !== null &&
        typeof scroller === 'object'
      )
        assert.equal(scroller['overflow'], undefined, name);
  }
  const { marginInline, paddingInline } = rule(
    `&.${gutterClassName} .cm-scroller`,
  );
  // A preview in a box has no gutter to hold.
  assert.equal(rule('.cm-scroller').marginInline, undefined);
  assert.equal(
    rule(`&:not(.${gutterClassName}) .cm-np-heading-mark .cm-np-hang-source`)[
      'visibility'
    ],
    'hidden',
  );
  const gutter = 'var(--cm-np-gutter, calc(var(--spacing) * 6))';
  assert.equal(marginInline, `calc(${gutter} * -1)`);
  assert.equal(paddingInline, gutter);
});

await test('the browser gets each rule of the theme with a valid selector', () => {
  // The defect this covers: `&` inside a media query became the line of the
  // query, so the browser dropped the smaller gutter of a phone.
  const rules = EditorState.create({ extensions: editorTheme('light') })
    .facet(EditorView.styleModule)
    .flatMap((module) => module.getRules().split('\n'));
  for (const text of rules)
    assert.ok(text.lastIndexOf('@') <= 0, `an at-rule in a selector: ${text}`);
  const phone = rules.find((text) =>
    text.startsWith('@media (pointer: coarse) and (width < 48rem)'),
  );
  assert.match(
    phone ?? '',
    /\{\.\S+ \.cm-scroller \{--cm-np-gutter: calc\(var\(--spacing\) \* 4\);\}\}$/,
  );
});

await test('the space above the first line scrolls with the text', () => {
  // The whole space above the first line sits on the editable element, so it
  // moves with the text and leaves no fixed strip under the frame header. The
  // space under the last line stays large, because a click there must still
  // reach the editable element and place the caret.
  const content = rule('.cm-content');
  assert.equal(content.paddingBlock, undefined);
  assert.equal(content.paddingBlockStart, 'calc(var(--spacing) * 6)');
  assert.equal(content.paddingBlockEnd, 'calc(var(--spacing) * 6)');
});

await test('the scroller stretches its content over its full height', () => {
  assert.equal(rule('.cm-scroller').alignItems, 'stretch');
  assert.equal(rule('.cm-content').width, '100%');
});

await test('the reading measure is padding and never a width', () => {
  // A width on `.cm-content` leaves the strip left and right of the text
  // outside the editable element, and a click in that strip places no caret.
  assert.equal(rule('.cm-content').maxWidth, undefined);
  assert.equal(rule('.cm-content').width, '100%');
  assert.equal(rule('.cm-line').maxWidth, 'var(--container-note)');
  assert.equal(rule('.cm-np-widget-block').maxWidth, 'var(--container-note)');
});

await test('the note column is centred by the padding of the content', () => {
  // The padding centres the column, and it is the only place that can: a
  // centring margin on the line moves every block except a table, because a
  // table row is an internal table box and CSS gives it no margin. The padding
  // never falls under the smallest step, so a narrow screen keeps a strip to
  // click on.
  assert.equal(
    rule('.cm-content').paddingInline,
    'var(--spacing-note-text-edge)',
  );
  assert.equal(rule('.cm-line').marginInline, '0');
  assert.equal(rule('.cm-np-widget-block').marginInline, '0');
});

await test('a block widget keeps its space in a padding the editor measures', () => {
  // Regression: the space above and below a picture, a diagram and display
  // math was a margin. The editor measures the box of a block widget and not
  // its margin, so every line below the widget stood lower on the screen
  // than the editor knew. A click in the lower part of a line, or of a table
  // row, under a picture landed on the line below it.
  const block = rule('.cm-np-widget-block');
  assert.equal(block.marginBlock, '0');
  assert.equal(block.marginBlockStart, undefined);
  assert.equal(block.marginBlockEnd, undefined);
  assert.equal(block.paddingBlock, 'var(--spacing-note-block)');
});

await test('a table row carries no margin, so none decides its column', () => {
  // The regression this holds: the table was the one construct that a
  // centring margin could not move, so it sat a hundred pixels left of every
  // other block of the note.
  assert.equal(rule('.cm-np-table-line').display, 'grid');
  assert.equal(
    rule('.cm-np-table-line').gridTemplateColumns,
    'max-content var(--notes-table-columns)',
  );
  assert.equal(rule('.cm-np-table-line').marginInline, undefined);
  assert.equal(rule('.cm-np-table-line').marginLeft, undefined);
});

await test('the heading ramp tightens its letters at the large steps', () => {
  assert.equal(rule('.cm-np-h1').letterSpacing, 'var(--tracking-display)');
  assert.equal(rule('.cm-np-h2').letterSpacing, 'var(--tracking-heading)');
  assert.equal(rule('.cm-np-h3').letterSpacing, 'var(--tracking-heading)');
  for (const level of [4, 5, 6])
    assert.equal(rule(`.cm-np-h${String(level)}`).letterSpacing, 'normal');
});

await test('every heading level keeps the shared line edge', () => {
  for (let level = 1; level <= 6; level += 1) {
    const heading = rule(`.cm-np-h${String(level)}`);
    assert.equal(heading.maxWidth, undefined);
    assert.equal(heading.marginInline, undefined);
    assert.equal(heading.marginInlineStart, undefined);
    assert.equal(heading.paddingInline, undefined);
    assert.equal(heading.paddingInlineStart, undefined);
  }
});

await test('the note body reads in the strong text color', () => {
  assert.equal(rule('&').color, 'var(--notes-text-strong)');
});

await test('the line the caret sits on takes no fill', () => {
  // A band across the text makes the note read as a table of rows. The
  // declaration stays, because `highlightActiveLine` of CodeMirror ships a
  // fill of its own from outside the palette and only a name turns it off.
  assert.equal(rule('.cm-activeLine').backgroundColor, 'transparent');
  assert.equal(rule('.cm-activeLine').backgroundClip, undefined);
});

await test('the rhythm of the note comes from the blank lines of the note', () => {
  // The defect this holds: a line carried one step of padding at the top and
  // one at the bottom, and the blank line between two paragraphs carried both
  // as well, so one paragraph stood two line heights from the next.
  assert.equal(rule('.cm-line').paddingBlock, '0');
});

await test('the first line of a note starts at the top of the text', () => {
  // There is no block above the first line, so the heading rhythm would only
  // push the title of a note away from the name that titles it.
  assert.equal(rule('.cm-line:first-child').paddingBlockStart, '0');
  // A heading keeps more space above its own text than below it, so it
  // groups with the text it titles. The blank line of the source carries the
  // rest of that space.
  const heading = rule('.cm-np-heading');
  assert.equal(heading.paddingTop, 'calc(var(--spacing) * 4)');
  assert.equal(heading.paddingBottom, '0');
});

await test('a code block is one card with a closed edge', () => {
  // Each line of the block is an element of its own and nothing wraps them,
  // so the fill and the two side edges belong to every line and the first and
  // the last line close the box.
  const line = rule('.cm-np-code-block-line');
  assert.equal(line.backgroundColor, 'var(--notes-surface)');
  assert.equal(line.borderInline, '1px solid var(--notes-border-subtle)');
  assert.equal(
    rule('.cm-np-code-block-open').borderStartStartRadius,
    'var(--radius-lg)',
  );
  assert.equal(
    rule('.cm-np-code-block-close').borderEndEndRadius,
    'var(--radius-lg)',
  );
});

await test('a subscript, a superscript and small text read the named note steps', () => {
  // Review R2. The adapter wrote 75 %, 80 % and two em offsets of its own.
  for (const selector of ['.cm-np-html-sub', '.cm-np-html-sup']) {
    assert.equal(rule(selector).fontSize, 'var(--text-note-script)');
    assert.equal(
      rule(selector).lineHeight,
      'var(--text-note-script--line-height)',
    );
  }
  assert.equal(rule('.cm-np-html-sub').verticalAlign, 'sub');
  assert.equal(rule('.cm-np-html-sup').verticalAlign, 'super');
  assert.equal(rule('.cm-np-html-small').fontSize, 'var(--text-note-small)');
  // No rule of the inline HTML holds a number of its own.
  for (const [selector, declarations] of Object.entries(noteSurfaceStyle()))
    if (selector.startsWith('.cm-np-html'))
      for (const value of Object.values(declarations))
        if (typeof value === 'string')
          assert.doesNotMatch(value, /^-?[0-9.]+(?:%|em)$/, selector);
});

await test('an HTML tag reads as a quiet mark and never in the code colours', () => {
  // The grammar parses a tag as HTML, and the code highlighter paints the parts
  // of a tag, so the mark gives every part its own quiet colour back.
  const tag = rule('.cm-np-html');
  assert.equal(tag.color, 'var(--notes-text-muted)');
  assert.equal(tag.fontFamily, undefined);
  assert.equal(rule('.cm-np-html *').color, 'inherit');
  assert.equal(rule('.cm-np-marker').color, tag.color);
});

await test('a mark reads at 4.5 to 1 on the page, a highlight and a selection', () => {
  const inkOf = (selector: string) =>
    Object.entries(noteSurfaceStyle()).find(([name]) =>
      name.split(', ').includes(selector),
    )?.[1];
  const muted = { color: 'var(--notes-text-muted)' };
  const strong = { color: 'var(--notes-text-strong)' };
  for (const mark of ['.cm-np-marker', '.cm-np-html']) {
    assert.deepEqual(inkOf(mark), muted);
    for (const filled of [
      `.cm-np-html-mark ${mark}`,
      `.cm-searchMatch ${mark}`,
      `${mark} .cm-searchMatch`,
      `${mark}::selection`,
    ])
      assert.deepEqual(inkOf(filled), strong, filled);
  }
  for (const { id, tokens } of themes) {
    for (const fill of [tokens.background, tokens.surface, tokens.surfaceHover])
      assert.ok(contrastRatio(tokens.textMuted, fill) >= 4.5, id);
    const highlight = derivedValue(tokens, 'markSurface');
    for (const [share, page] of [
      [0, highlight],
      [0.22, tokens.background],
      [0.22, tokens.surfaceHover],
      [0.4, tokens.background],
    ] as const) {
      const fill = mixHexColors(tokens.focus, page, share) ?? page;
      // The text of this palette itself has less contrast on a strong match.
      const least =
        id === 'solarized-dark' || id === 'tokyo-night-day' ? 4 : 4.5;
      assert.ok(contrastRatio(tokens.textStrong, fill) >= least, id);
    }
  }
});

await test('the task box normally uses the note theme', () => {
  // The native box paints the accent of the operating system, which no palette
  // reaches, so the appearance is removed and the box, its fill and its mark
  // all read theme names.
  const box = rule('.cm-np-task');
  assert.equal(box.appearance, 'none');
  assert.equal(box.border, '1px solid var(--notes-border)');
  assert.equal(box.backgroundColor, 'var(--notes-bg)');
  assert.equal(box.borderRadius, 'var(--radius-sm)');
  assert.equal(
    rule('.cm-np-task:checked').backgroundColor,
    'var(--notes-accent-fill)',
  );
  assert.equal(rule('.cm-np-task-mark').color, 'var(--notes-accent-on-fill)');
  assert.equal(rule('.cm-np-task-mark').display, 'none');
  assert.equal(rule('.cm-np-task:checked + .cm-np-task-mark').display, 'block');
});

await test('forced colors use the native task checkbox and its check mark', () => {
  const forced = rule('@media (forced-colors: active)');
  assert.deepEqual(forced['.cm-content .cm-np-task'], { appearance: 'auto' });
  assert.deepEqual(
    forced['.cm-content .cm-np-task:checked + .cm-np-task-mark'],
    {
      display: 'none',
    },
  );
});

await test('forced colors show marked words in the colours of the system', () => {
  const forced = rule('@media (forced-colors: active)');
  assert.deepEqual(forced['.cm-content .cm-np-html-mark'], {
    forcedColorAdjust: 'none',
    backgroundColor: 'Mark',
    color: 'MarkText',
  });
});

await test('the task box centres on the capital band of its line', () => {
  // The box is a control inside a line of text, so a person reads the two as
  // one line. `text-bottom` set the foot of the box on the foot of the
  // descender, which put the centre of the box about 2 px below the centre of
  // the word beside it, and the box read as one that had slipped off the
  // line. The alignment therefore lifts the box by half the capital height of
  // the face in use, `cap`, less half its own edge, so the centre of the box
  // meets the centre of the capital band. No number of Geist appears here:
  // the browser reads the metric of whatever face the line renders in.
  const shell = rule('.cm-np-task-box');
  const size = 'var(--spacing-note-list-marker)';
  assert.equal(shell.width, size, 'the box reads one name for its edge');
  assert.equal(shell.height, size, 'the box reads one name for its edge');
  assert.equal(shell.verticalAlign, 'var(--alignment-note-task)');
});

await test('an empty task anchors its touch target to the checkbox', () => {
  const coarse = rule('@media (pointer: coarse)');
  assert.equal(rule('.cm-np-task-box').position, 'relative');
  assert.equal(coarse['.cm-np-task-box'], undefined);
  assert.deepEqual(coarse['.cm-np-task-hit'], {
    insetBlock: 'calc((100% - var(--spacing-touch-target)) / 2) auto',
    insetInline: 'auto calc(-1 * var(--spacing-note-list-gap))',
    width: 'var(--spacing-touch-target)',
    height: 'var(--spacing-touch-target)',
    pointerEvents: 'none',
  });
});

await test('a footnote label is raised and quiet, and a definition reads as a footnote', () => {
  // A label in the editor opens nothing, so it never takes the accent of a
  // link.
  assert.equal(rule('.cm-np-footnote').color, 'var(--notes-text-muted)');
  assert.equal(rule('.cm-np-footnote').verticalAlign, 'super');
  assert.equal(rule('.cm-np-footnote').fontSize, 'var(--text-note-reference)');
  assert.equal(
    rule('.cm-np-footnote-definition').color,
    'var(--notes-text-muted)',
  );
  assert.equal(
    rule('.cm-np-footnote-definition').fontSize,
    'var(--text-note-definition)',
  );
});

await test('a list marker is quiet and never the accent', () => {
  // The accent marks a link, the caret and the selection, and a bullet states
  // none of those.
  assert.equal(rule('.cm-np-bullet').color, 'var(--notes-text-muted)');
  assert.equal(rule('.cm-np-bullet').fontWeight, undefined);
  assert.equal(rule('.cm-np-list-number').color, 'var(--notes-text-muted)');
});

await test('a wrapped item starts on the first letter of its own text', () => {
  // The defect this covers: the editor wraps every line, so the second line
  // of a long item started again at the left edge, under the box or the
  // bullet, and one item read as two.
  //
  // The lead can widen for an ordered label that exceeds the marker width.
  const line = rule('.cm-np-list-line');
  const lead = rule('.cm-np-list-lead');
  const body = rule('.cm-np-list-body');
  assert.equal(line.display, 'table');
  assert.equal(line.width, '100%');
  assert.equal(line.lineHeight, 'var(--leading-note-list)');
  assert.equal(line.paddingBlockEnd, 'var(--spacing-note-list-item)');
  assert.equal(lead.display, 'table-cell');
  assert.equal(lead.width, undefined);
  // Chromium leaves a percentage in the padding of a cell out of the width of
  // its column, so the line carries the indent of a nested item.
  // A list in a quote keeps the gutter of the quote, which is the padding of
  // the same line.
  assert.equal(line.paddingInlineStart, undefined);
  assert.equal(
    rule('.cm-np-list-nested').paddingInlineStart,
    'clamp(0px, 100% - var(--spacing-note-min-content) - var(--spacing-note-list-indent), var(--spacing-note-list-indent) * var(--cm-np-list-depth))',
  );
  assert.equal(lead.paddingInlineStart, undefined);
  // The source spaces of a nested item keep their own width in the lead.
  assert.equal(lead.whiteSpace, 'pre');
  assert.equal(lead.paddingInlineEnd, 'var(--spacing-note-list-gap)');
  assert.equal(body.display, 'table-cell');
  assert.equal(body.width, '100%');
});

await test('every cell of a line is a mark that no other mark splits', () => {
  // A mark element that the theme makes a table cell reads right only while
  // it is one element. CodeMirror splits a mark around a mark that wraps a
  // part of it, and each part became a cell: a find match in a task put the
  // matched word in a narrow cell at the right edge. The live preview draws
  // the marks of `layoutClasses` outside every other mark, so a cell rule
  // names one of them, and each of them is a cell.
  const cells = new Set<string>();
  for (const [selector, declarations] of Object.entries(noteSurfaceStyle())) {
    if (
      declarations.display !== 'table-cell' &&
      !layoutClasses.has(selector.slice(1))
    )
      continue;
    for (const part of selector.split(',')) {
      const name = /^\.([\w-]+)$/.exec(part.trim())?.[1];
      assert.ok(name !== undefined, `${part} is a cell of no one class`);
      assert.ok(layoutClasses.has(name), `${name} is a cell that can split`);
      cells.add(name);
    }
  }
  assert.deepEqual([...cells].sort(), [...layoutClasses].sort());
});

await test('the pointer over a link says that a click opens it', () => {
  // A plain click on a link opens it, so the cursor states that before the
  // click. A link the selection touches shows its source and is being edited,
  // so it takes the text cursor back. `live-preview/links.ts` adds the open class
  // from the same reveal rule that shows the source.
  assert.equal(rule('.cm-np-link').cursor, 'pointer');
  assert.equal(rule('.cm-np-link-open').cursor, 'text');
});

await test('strong text and a heading read one weight', () => {
  // One name for one fact, so the note and the published page cannot drift.
  assert.equal(
    rule('.cm-np-bold').fontWeight,
    'var(--font-weight-note-heading)',
  );
  assert.equal(
    rule('.cm-np-table-head').fontWeight,
    'var(--font-weight-note-heading)',
  );
  for (let level = 1; level <= 6; level += 1)
    assert.equal(
      rule(`.cm-np-h${String(level)}`).fontWeight,
      'var(--font-weight-note-heading)',
    );
});

await test('a link states itself with the accent and a quiet underline', () => {
  const link = rule('.cm-np-link');
  assert.equal(link.color, 'var(--notes-accent-text)');
  assert.equal(link.textDecorationLine, 'underline');
  assert.equal(
    link.textDecorationColor,
    'color-mix(in srgb, var(--notes-accent-text) 35%, transparent)',
  );
  assert.equal(link.textUnderlineOffset, '3px');
});

await test('a table is a grid of hairlines that scrolls on its own', () => {
  // One element wraps the lines of a table, so the table moves inside its
  // outline and the rest of the note stays where it is.
  const wrapper = rule('.cm-np-table');
  assert.equal(wrapper.overflowX, 'auto');
  assert.equal(wrapper.borderCollapse, 'collapse');
  // Regression: the editor measures the padding of a wrapper and never its
  // margin, so a margin above the table put each row lower than the editor
  // knew, and a click or Home found the wrong row.
  assert.equal(wrapper.marginBlock, undefined);
  assert.equal(wrapper.marginBlockStart, undefined);
  assert.equal(wrapper.marginBlockEnd, undefined);
  assert.equal(wrapper.paddingBlock, 'var(--spacing-note-block)');
  // Regression: the table kept a margin at its start and room above it for
  // the handles, so it stood to the right of every other line of the note.
  // The grips straddle its edge now.
  assert.equal(wrapper.marginInlineStart, undefined);
  assert.equal(wrapper.paddingBlockStart, undefined);
  // Regression: the scrollbar of a table whose last rows are not drawn took
  // height that the editor does not measure, so the note jumped in a scroll.
  assert.equal(wrapper.scrollbarWidth, undefined);
  assert.equal(
    rule('.cm-np-table.cm-wrapper-partial-bottom').scrollbarWidth,
    'none',
  );
  const coarse = noteSurfaceStyle()['@media (pointer: coarse)'];
  assert.ok(
    coarse === undefined || !Object.keys(coarse).includes('.cm-np-table'),
  );
  // A hidden separator is a real cell that draws nothing, so a row holds no
  // loose node that the browser wraps in an anonymous cell of its own.
  const gap = rule('.cm-np-table-gap');
  assert.equal(gap.display, 'none');
  assert.equal(gap.border, undefined);
  const head = rule('.cm-np-table-head');
  const cell = rule('.cm-np-table-cell');
  for (const box of [head, cell]) {
    // The measured sizes count 1 px on all sides, and only the rule below
    // the row shows.
    assert.equal(box.border, '1px solid transparent');
    // Source widths are stable estimates. A wide glyph must wrap inside
    // its track instead of painting over the next cell.
    assert.equal(box.whiteSpace, 'pre-wrap');
    assert.equal(box.overflowWrap, 'anywhere');
    assert.equal(box.wordBreak, 'normal');
    // Empty and populated grid cells share the readable editing floor.
    assert.equal(box.minWidth, 'var(--container-table-cell-min)');
  }
  // The rule below the head is stronger than the hairline between two rows.
  assert.equal(head.borderBlockEndColor, 'var(--notes-border-line)');
  assert.equal(cell.borderBlockEndColor, 'var(--notes-border-subtle)');
  assert.equal(head.backgroundColor, 'var(--notes-surface)');
  // The cell of the caret takes no focus ring, because typing shows none.
  assert.equal(noteSurfaceStyle()['.cm-np-table-active'], undefined);
  assert.equal(rule('.cm-content').outline, 'none');
  // No rule draws a separator, because no separator is on the screen.
  const style = noteSurfaceStyle();
  assert.ok(
    !Object.keys(style).some((selector) => selector.includes('table-pipe')),
  );
});

await test('the language of a fence is a value and not a label', () => {
  const info = rule('.cm-np-code-info');
  assert.equal(info.textTransform, undefined);
  assert.equal(info.letterSpacing, undefined);
  assert.equal(info.fontFamily, 'var(--font-mono)');
});

await test('the focus ring goes round the whole code card and never one line', () => {
  // An outline around the line of the caret drew a second box inside the
  // card, which read as a block of its own (issue 517). The ring is the edge
  // colour of every line of the card while the text has the focus.
  const style = noteSurfaceStyle();
  for (const [selector, declarations] of Object.entries(style))
    if (selector.includes('cm-activeLine') || selector.includes('code-block'))
      assert.ok(!JSON.stringify(declarations).includes('outline'), selector);
  assert.equal(
    rule('&.cm-focused .cm-np-code-block-active').borderColor,
    'var(--notes-border-line)',
  );
  // A match reads by its tint and draws no edge of its own.
  for (const selector of [
    '.cm-searchMatch',
    '.cm-searchMatch.cm-searchMatch-selected',
  ]) {
    const match = rule(selector);
    assert.equal(match.outline, undefined, selector);
    assert.equal(match.border, undefined, selector);
  }
});

await test('the pictures beside hidden text end no line and make none taller', () => {
  assert.equal(rule('.cm-line .cm-widgetBuffer').position, 'absolute');
  // They take their place from a cell, so the table clips them.
  assert.equal(rule('.cm-np-table-cell').position, 'relative');
  assert.equal(rule('.cm-np-table-head').position, 'relative');
});

await test('one and two signs of a heading are larger than three', () => {
  const size = (selector: string) => rule(selector).fontSize;
  const mark = '.cm-np-heading-mark .cm-np-marker';
  assert.equal(size(mark), 'var(--text-note-hanging)');
  assert.equal(
    size(`:is(.cm-np-h1, .cm-np-h2) ${mark}`),
    'var(--text-note-reference)',
  );
});

await test('front matter uses the metadata style from the theme', () => {
  const frontMatter = rule('.cm-np-front-matter');
  assert.equal(frontMatter.fontFamily, 'var(--font-mono)');
  assert.equal(frontMatter.color, 'var(--notes-text-muted)');
  assert.equal(frontMatter.backgroundColor, 'var(--notes-surface-hover)');
});

await test('a block quote reads in the muted text color', () => {
  assert.equal(rule('.cm-np-quote').color, 'var(--notes-text-muted)');
});

await test('a block quote draws a left bar and never a box', () => {
  // The GitHub style is one bar on the left. A fill, a radius, or an edge on
  // another side turns the quote back into the box this test guards against.
  for (const selector of [
    '.cm-np-quote',
    '.cm-np-quote-1',
    '.cm-np-quote-2',
    '.cm-np-quote-3',
    '.cm-np-quote-4',
  ]) {
    const quote = rule(selector);
    for (const property of [
      'background',
      'backgroundColor',
      'border',
      'borderTop',
      'borderBottom',
      'borderInlineEnd',
      'borderBlock',
      'borderRadius',
      'boxShadow',
      'outline',
    ])
      assert.equal(quote[property], undefined, `${selector} sets ${property}`);
  }
});

await test('a quote keeps a bar when forced colors remove its background', () => {
  const forced = rule('@media (forced-colors: active)');
  assert.deepEqual(forced['.cm-content .cm-np-quote'], {
    borderInlineStart: '2px solid',
  });
});

await test('each quote level adds one bar from the theme palette', () => {
  for (let level = 1; level <= 4; level += 1) {
    const quote = rule(`.cm-np-quote-${String(level)}`);
    const layers = text(quote, 'backgroundImage');
    assert.equal(layers.split('linear-gradient').length - 1, level);
    // The bar is the one divider and not the component edge, which the product
    // keeps for a control whose state a person reads.
    assert.ok(layers.includes('var(--notes-border-line)'));
    // Every color of the adapter is a palette variable, so a literal here
    // would put a color outside the theme registry.
    assert.ok(!/#[0-9a-fA-F]{3}|rgba?\(/.test(layers));
    assert.equal(text(quote, 'backgroundPosition').split(',').length, level);
    // Two pixels of bar. A quote is quiet text with a mark beside it, not a
    // block with a rail.
    assert.equal(quote.backgroundSize, 'calc(var(--spacing) * 0.5) 100%');
    assert.equal(quote.backgroundRepeat, 'no-repeat');
    // The text clears the last bar by the same step that separates two bars.
    assert.equal(
      quote.paddingInlineStart,
      `calc(var(--spacing) * ${String(level * 4)})`,
    );
  }
});

await test('the column keeps room for the grip of a list item where it shows', () => {
  // The grip shows under one media query, and the same query gives the column
  // its room, so a grip is never cut at the edge.
  const media = rule(`@media ${gripPointerQuery}`);
  const content = media['.cm-content'];
  assert.ok(typeof content === 'object' && content !== null);
  if (typeof content !== 'object' || content === null) return;
  assert.equal(
    text(content, 'paddingInlineStart'),
    'var(--spacing-note-text-grip-edge)',
  );
  // The room is one step wider than the grip.
  assert.equal(
    text(rule('.cm-np-list-grip'), 'width'),
    'calc(var(--spacing) * 4)',
  );
  // A finger gets no grip, and the grip takes no scroll of the page.
  assert.match(gripPointerQuery, /hover: hover/);
  assert.match(gripPointerQuery, /pointer: fine/);
  assert.equal(rule('.cm-np-list-grip').touchAction, 'none');
});

await test('the completion list is a menu of the design and its rows are rows', () => {
  // Issue 247. The list had square corners and a selected row in the ink
  // fill, which read as a black row. It takes the menu and row values now.
  const list = rule('.cm-tooltip');
  // Review of issue 247: the list wrote the values of the menu by hand. It
  // reads the one table of the menu surface of `packages/ui`.
  for (const [property, value] of Object.entries(menuSurfaceStyle))
    assert.equal(list[property], value, property);
  assert.equal(list.padding, 'var(--spacing)');
  assert.equal(list.borderRadius, 'var(--radius-lg)');
  assert.equal(list.boxShadow, 'var(--shadow-overlay)');
  assert.equal(list.backgroundColor, 'var(--notes-surface-overlay)');
  assert.equal(list.border, '1px solid var(--notes-border-overlay)');
  const row = rule('.cm-tooltip.cm-tooltip-autocomplete > ul > li');
  assert.equal(row.borderRadius, 'var(--radius-md)');
  assert.equal(row.minHeight, 'var(--spacing-compact-control)');
  const chosen = rule(
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]',
  );
  assert.equal(chosen.backgroundColor, 'var(--notes-surface-active)');
  assert.equal(chosen.color, 'var(--notes-text-strong)');
  assert.ok(
    !JSON.stringify(chosen).includes('accent'),
    'a chosen row takes no accent',
  );
});

await test('a list cut by a short room scrolls and keeps every row', () => {
  // On a phone the keyboard leaves a short room at the caret, so CodeMirror
  // gives the tooltip a height of its own. The list kept its own height and
  // the tooltip cut its last rows out of reach.
  const tooltip = rule('.cm-tooltip.cm-tooltip-autocomplete');
  assert.equal(tooltip.display, 'flex');
  assert.equal(tooltip.flexDirection, 'column');
  assert.equal(rule('.cm-tooltip.cm-tooltip-autocomplete > ul').minHeight, '0');
});

await test('the rules of the panels keep the rules of the surface', () => {
  // The panel rules join the one style object, so a selector of both would
  // drop the rule of the surface. The frame of the editor keeps its fill and
  // its bounded height, and the one coarse block keeps the touch rules.
  const frame = rule('&');
  assert.equal(frame.backgroundColor, 'var(--notes-bg)');
  assert.equal(frame.height, '100%');
  const coarse = rule('@media (pointer: coarse)');
  assert.ok('.cm-np-table-handle-row' in coarse);
  assert.ok('.cm-np-code-bar' in coarse);
  assert.deepEqual(coarse['.cm-tooltip.cm-tooltip-autocomplete > ul > li'], {
    minHeight: 'var(--spacing-touch-target)',
  });
  const selectors = Object.keys(noteSurfaceStyle());
  assert.ok(
    selectors.indexOf('.cm-tooltip.cm-tooltip-autocomplete > ul > li') <
      selectors.indexOf('@media (pointer: coarse)'),
    'touch sizes follow the default sizes',
  );
});

await test('a match of the find panel takes the tint of a selection', () => {
  // Issue 247. The current match took the ink fill and read as a grey block.
  for (const selector of [
    '.cm-searchMatch',
    '.cm-searchMatch.cm-searchMatch-selected',
  ]) {
    const fill = text(rule(selector), 'backgroundColor');
    assert.ok(fill.includes('--notes-focus'), fill);
    assert.ok(!fill.includes('accent'), fill);
  }
});

await test('a code card keeps even room and no empty band', () => {
  // The bar of a fence stands on the opening fence line, so the card keeps the
  // same room above its first line and below its last. Only an indented block,
  // which has no fence, keeps the room of the bar.
  assert.equal(
    rule('.cm-np-code-block-open').paddingBlockStart,
    rule('.cm-np-code-block-close').paddingBlockEnd,
  );
  assert.equal(
    rule('.cm-np-code-block-bar').paddingBlockStart,
    rule('.cm-np-code-bar').height,
  );
});

await test('a fence line is quiet and its language is a small label', () => {
  const fence = rule('.cm-np-code-fence');
  assert.equal(fence.fontSize, 'var(--text-note-reference)');
  assert.equal(fence.color, undefined);
  assert.deepEqual(rule('.cm-np-code-fence-quiet'), {
    color: 'var(--notes-text-muted)',
  });
  const info = rule('.cm-np-code-info');
  assert.equal(info.backgroundColor, 'var(--notes-surface-hover)');
  assert.equal(info.borderRadius, 'var(--radius-sm)');
});

await test('a note keeps its tone when a person selects an accent', () => {
  for (const alert of ['note', 'important'])
    assert.match(
      text(rule(`.cm-np-alert-${alert}`), '--cm-np-quote-bar'),
      /^var\(--notes-info-text,/,
    );
});
