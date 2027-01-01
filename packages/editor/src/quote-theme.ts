/** The look of a block quote and of an alert in the note surface. */

/**
 * The tone of a note. The accent of a person does not move it, so a green
 * accent does not make a note look like a tip.
 */
const noteTone = 'var(--notes-info-text, var(--notes-accent-text))';

/** The width of one quote bar. */
const quoteBarWidth = 'calc(var(--spacing) * 0.5)';

/** The distance from one quote bar to the next, and to the quoted text. */
export const quoteBarStep = 4;

/** The distance of one bar of a quote from the side where its lines start. */
const barOffset = (index: number): string =>
  `calc(var(--spacing) * ${String(index * quoteBarStep)})`;

/**
 * The bars and the text inset of one block quote level.
 *
 * A block quote reads like the GitHub style: a solid bar on the left, the
 * text clear of that bar, and a quieter text color. It is not a box. There
 * is no fill, no radius, and no edge on the other three sides.
 *
 * CodeMirror gives each quoted line its own element, so a bar is a
 * background stripe of that line and the stripes of neighbour lines join
 * into one continuous bar. One flat line element cannot hold a nested
 * element, so a quote inside a quote adds one more stripe one step further
 * in, and the reader counts one bar for each level. Each stripe is a solid
 * background layer in the divider color of the palette, which is the color of
 * every rule of the product; the layer list, the layer size, and the layer
 * position are the only way to put a stripe at an offset without a second
 * element.
 */
function quoteLevel(level: number): Record<string, string> {
  const layers: string[] = [];
  const positions: string[] = [];
  for (let index = 0; index < level; index += 1) {
    // The bar reads one colour name, so an alert repaints every bar of its
    // quote by setting that name and nothing else.
    layers.push(
      'linear-gradient(var(--cm-np-quote-bar, var(--notes-border-line)), var(--cm-np-quote-bar, var(--notes-border-line)))',
    );
    positions.push(`${barOffset(index)} 0`);
  }
  return {
    backgroundImage: layers.join(', '),
    backgroundPosition: positions.join(', '),
    backgroundSize: `${quoteBarWidth} 100%`,
    backgroundRepeat: 'no-repeat',
    paddingInlineStart: `calc(var(--spacing) * ${String(level * quoteBarStep)})`,
  };
}

/** The bars of a quote from right to left. A background has no logical side. */
const barsAtRight = (level: number): Record<string, string> => ({
  backgroundPosition: Array.from(
    { length: level },
    (_, index) => `right ${barOffset(index)} top 0`,
  ).join(', '),
});

export const quoteStyle = {
  // A quoted line keeps the quieter text color of the palette. The bars
  // come from the level rules below, which follow this rule, so a deeper
  // level replaces the layers of the level above it.
  //
  // A bar is a background layer, so it must reach both edges of the line
  // box, which is where a background paints by default. A quote therefore
  // keeps one continuous bar whether the caret is on it or not.
  '.cm-np-quote': {
    color: 'var(--notes-text-muted)',
  },
  '.cm-np-quote-1': quoteLevel(1),
  '.cm-np-quote-2': quoteLevel(2),
  '.cm-np-quote-3': quoteLevel(3),
  '.cm-np-quote-4': quoteLevel(4),
  '.cm-np-quote-1[dir="rtl"]': barsAtRight(1),
  '.cm-np-quote-2[dir="rtl"]': barsAtRight(2),
  '.cm-np-quote-3[dir="rtl"]': barsAtRight(3),
  '.cm-np-quote-4[dir="rtl"]': barsAtRight(4),

  // An alert is a block quote that states a tone (`alerts.ts` of
  // `@tidynotebook/markdown`). It is content and not a quotation, so it takes
  // the ink of the note back, and its bar and its title take the one colour of
  // the tone.
  //
  // The palette names three tones, an accent, a success and a danger, so the
  // five alerts of GitHub map onto those three and the title word states
  // which one a person is reading.
  '.cm-np-alert': { color: 'var(--notes-text)' },
  '.cm-np-alert-note': { '--cm-np-quote-bar': noteTone },
  '.cm-np-alert-important': { '--cm-np-quote-bar': noteTone },
  '.cm-np-alert-tip': { '--cm-np-quote-bar': 'var(--notes-success-text)' },
  '.cm-np-alert-warning': { '--cm-np-quote-bar': 'var(--notes-danger-text)' },
  '.cm-np-alert-caution': { '--cm-np-quote-bar': 'var(--notes-danger-text)' },
  '.cm-np-alert-title': {
    color: 'var(--cm-np-quote-bar)',
    fontWeight: 'var(--font-weight-note-heading)',
  },
};

/**
 * Forced colours remove a background stripe, so one border states the quote.
 */
export const forcedQuoteStyle = { borderInlineStart: '2px solid' };
