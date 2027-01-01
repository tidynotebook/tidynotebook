/** The style of a source that hangs in the margin of the note. */
import { quoteBarStep } from './quote-theme.ts';

export const selectionFill =
  'color-mix(in srgb, var(--notes-focus) 22%, transparent)';

/** The class of an editor whose page has a gutter (`pageGutter`). */
export const gutterClassName = 'cm-np-page-gutter';

/** The gutter inside the scroller. A phone has a smaller one. */
const gutter = 'var(--cm-np-gutter, calc(var(--spacing) * 6))';

/**
 * The source of a marker, which hangs beside the text and never pushes it.
 *
 * The outer mark is the box of the drawn marker: the label of a number, the
 * square of a task box, or no width at all for a marker that the drawn line
 * hides. The source stands in it with its end on the end of the box, so a wider
 * source grows into the margin.
 */
export const hangingSourceStyle = {
  '.cm-np-hang': { position: 'relative' },
  // The empty text gives the box the line that its source stands on.
  '.cm-np-hang::before': { content: '"\\200b"', visibility: 'hidden' },
  '.cm-np-hang[data-label]::before': { content: 'attr(data-label)' },
  '.cm-np-hang-source': {
    position: 'absolute',
    insetInlineEnd: '0',
    insetBlockStart: '0',
    whiteSpace: 'pre',
  },
  // Composed text at the start of the source is text of the line for now.
  '&[data-composes-source] .cm-np-hang-source': { position: 'static' },
  '.cm-np-task-source': {
    display: 'inline-block',
    width: 'var(--spacing-note-list-marker)',
  },
  '.cm-np-task-source .cm-np-marker': { fontSize: 'var(--text-note-hanging)' },
  // These boxes are plain text, whose height is the one of the font and not
  // the one of the line.
  '.cm-np-quote-mark .cm-np-hang-source, .cm-np-footnote-mark .cm-np-hang-source':
    {
      lineHeight: 'normal',
    },
  // The marks stand before the whole line and not only before the text, so they
  // never cover the bar of a quote or the marker of an item.
  '.cm-np-hang.cm-np-heading-mark': { position: 'static' },
  '.cm-np-heading-mark .cm-np-hang-source': {
    insetInlineEnd: '100%',
    insetBlockStart: 'auto',
    lineHeight: 'inherit',
    wordSpacing: '-0.125em',
  },
  // A preview in a box has no margin for them, and nobody edits its headings.
  [`&:not(.${gutterClassName}) .cm-np-heading-mark .cm-np-hang-source`]: {
    visibility: 'hidden',
  },
  '.cm-np-heading-mark .cm-np-marker': {
    fontSize: 'var(--text-note-hanging)',
  },
  // One and two marks have room in the margin for a size that is easy to read.
  ':is(.cm-np-h1, .cm-np-h2) .cm-np-heading-mark .cm-np-marker': {
    fontSize: 'var(--text-note-reference)',
  },
  // A narrow note has no room for more than three marks beside its text.
  '@container (width < 46rem)': {
    '.cm-np-heading-mark-long .cm-np-marker': {
      display: 'inline-block',
      width: '1.85em',
      lineHeight: '1',
      textAlign: 'end',
      verticalAlign: 'middle',
      whiteSpace: 'normal',
      overflowWrap: 'anywhere',
    },
    '.cm-np-h4 .cm-np-heading-mark-long .cm-np-marker': { width: '1.25em' },
  },
  // The size of a large heading would push the mark over the heading marks.
  '.cm-np-heading .cm-np-quote-mark': { fontSize: 'var(--text-note)' },
  '.cm-np-quote-mark .cm-np-hang-source': {
    insetInlineEnd: `calc(var(--spacing) * ${String(quoteBarStep)} * var(--cm-np-quote-after) + var(--spacing-note-list-indent) * var(--cm-np-quote-items))`,
  },
  '.cm-np-footnote-mark::before': {
    fontSize: 'var(--text-note-reference)',
    verticalAlign: 'super',
  },
  '.cm-np-footnote-mark .cm-np-footnote': { verticalAlign: 'baseline' },
  // The browser paints no selection on a control.
  '.cm-np-task-selected .cm-np-task-box::after': {
    content: '""',
    gridArea: '1 / 1',
    zIndex: '2',
    pointerEvents: 'none',
    borderRadius: 'var(--radius-sm)',
    backgroundColor: selectionFill,
  },
  // The scroller clips what stands outside it, so it holds the page gutter. The
  // text keeps its place, because the margin takes back what the padding adds.
  [`&.${gutterClassName} .cm-scroller`]: {
    marginInline: `calc(${gutter} * -1)`,
    paddingInline: gutter,
  },
  // No `&` in here: CodeMirror would put the line of the query in its place.
  '@media (pointer: coarse) and (width < 48rem)': {
    '.cm-scroller': { '--cm-np-gutter': 'calc(var(--spacing) * 4)' },
  },
};
