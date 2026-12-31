import { relativeLuminance, textContrastMinimum } from './theme.ts';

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

/** The theme variable behind the fill of each tone. */
export const markToneVariable: Readonly<Record<MarkTone, string>> = {
  neutral: '--notes-surface-active',
  violet: '--color-live-0',
  blue: '--color-live-1',
  amber: '--color-live-2',
  rose: '--color-live-3',
  green: '--color-live-4',
  indigo: '--color-live-5',
};

/** Up to this luminance, white letters have the contrast of text on a fill. */
const whiteLettersLuminance = 1.05 / textContrastMinimum - 0.05;

/** From this luminance, a fill is near the light surfaces of the themes. */
export const paleMarkLuminance = 0.5;
/** Up to this luminance, a fill is near the dark surfaces of the themes. */
export const deepMarkLuminance = 0.1;

/**
 * The classes of a mark with a free colour, `#rrggbb`.
 *
 * White letters are the first choice, as on the named colours. A fill on which
 * they have less than 4.5 to 1 takes black letters, which then have more than
 * 4.6 to 1. A fill that is near a light or a dark surface gets the edge of a
 * control on the themes with that surface, so the mark keeps its shape.
 */
export function ownMarkClassName(colour: string): string {
  const luminance = relativeLuminance(colour);
  const ink =
    luminance <= whiteLettersLuminance
      ? 'text-mark-own-light'
      : 'text-mark-own-dark';
  const edge =
    luminance >= paleMarkLuminance
      ? 'ring-1 ring-inset ring-mark-pale-edge'
      : luminance <= deepMarkLuminance
        ? 'ring-1 ring-inset ring-mark-deep-edge'
        : '';
  return `bg-mark-own ${ink} ${edge}`;
}

export const presenceAvatarShape =
  'shrink-0 items-center justify-center rounded-full text-avatar';
