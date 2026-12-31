/** The colours of a mark. Each one is a `--color-mark-*` theme token. */
export type MarkTone =
  'neutral' | 'violet' | 'blue' | 'amber' | 'rose' | 'green' | 'indigo';

/** Full class names, so the Tailwind scan finds every one of them. */
export const markToneClassName: Readonly<Record<MarkTone, string>> = {
  neutral: 'bg-active text-strong',
  violet: 'bg-mark-violet text-mark-ink',
  blue: 'bg-mark-blue text-mark-ink',
  amber: 'bg-mark-amber text-mark-ink',
  rose: 'bg-mark-rose text-mark-ink',
  green: 'bg-mark-green text-mark-ink',
  indigo: 'bg-mark-indigo text-mark-ink',
};

/**
 * The light of a colour from 0 to 1, near its WCAG luminance.
 *
 * The first load has this short form. It is sufficient here: white and black
 * letters both have 4.5 to 1 on a luminance from 0.175 to 0.183.
 */
function lightOf(colour: string): number {
  const channels = Number.parseInt(colour.slice(1), 16);
  const light = (shift: number) => (((channels >> shift) & 255) / 255) ** 2.2;
  return 0.2126 * light(16) + 0.7152 * light(8) + 0.0722 * light(0);
}

/**
 * The classes of a mark with a free colour, `#rrggbb`.
 *
 * White letters are the first choice, as on the named colours. A fill that is
 * near a light or a dark surface gets the edge of a control on the themes with
 * that surface, so the mark keeps its shape.
 */
export function ownMarkClassName(colour: string): string {
  const light = lightOf(colour);
  const ink = light <= 0.18 ? 'text-mark-own-light' : 'text-mark-own-dark';
  const edge =
    light >= 0.5
      ? 'ring-mark-pale-edge'
      : light <= 0.1
        ? 'ring-mark-deep-edge'
        : 'ring-transparent';
  return `bg-mark-own ring-1 ring-inset ${ink} ${edge}`;
}

function isTone(tone: string): tone is MarkTone {
  return tone in markToneClassName;
}

/** The classes of a mark: a tone of the theme, or a free colour. */
export function markClassName(tone: string): string {
  return isTone(tone) ? markToneClassName[tone] : ownMarkClassName(tone);
}

export const presenceAvatarShape =
  'shrink-0 items-center justify-center rounded-full text-avatar';
