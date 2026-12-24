/**
 * The accents that a person can put on any theme.
 *
 * An accent is one hue for the button fill, the link text and the focus ring.
 * A theme has fills of its own, so `withAccent` moves the hue toward black or
 * white until it meets the contrast rules of `theme-rules.ts` on that theme. A
 * person can therefore choose any colour and still read every screen.
 */
import {
  contrastRatio,
  derivedValue,
  mixHexColors,
  parseHexColor,
  relativeLuminance,
  shiftAwayFrom,
  fillHoverShift,
  textContrastMinimum,
  uiContrastMinimum,
  type Theme,
  type ThemeTokens,
} from '../theme.ts';

/** The accent that leaves a theme as its author made it. */
export const themeAccent = 'theme';

type AccentSeed = {
  readonly id: string;
  /** The name a person reads. */
  readonly name: string;
  readonly light: string;
  readonly dark: string;
  /** The button takes the strong text colour and only links take the hue. */
  readonly quietFill?: true;
};

/** Every named accent, in the order of the settings screen. */
export const accents: readonly AccentSeed[] = [
  { id: 'green', name: 'Green', light: '#236b52', dark: '#7cc4a6' },
  { id: 'blue', name: 'Blue', light: '#1f5fb8', dark: '#7fb0f2' },
  { id: 'violet', name: 'Violet', light: '#5b4bb5', dark: '#aaa0f0' },
  { id: 'plum', name: 'Plum', light: '#85396f', dark: '#dd9bca' },
  { id: 'amber', name: 'Amber', light: '#8f5510', dark: '#e3b061' },
  {
    id: 'neutral',
    name: 'Black and white',
    light: '#1a63c4',
    dark: '#6fa8f5',
    quietFill: true,
  },
];

const black = '#000000';
const white = '#ffffff';

const surfaceNames = [
  'background',
  'surface',
  'surfaceCard',
  'surfaceHover',
  'surfaceActive',
] as const;

/**
 * The nearest shade of a colour that passes, or `null`.
 *
 * Away from the page comes first. The other direction is for a colour that is
 * already at the end, such as white on a dark page.
 */
function nearestPassing(
  colour: string,
  poles: readonly [string, string],
  passes: (candidate: string) => boolean,
): string | null {
  for (let step = 0; step <= 100; step += 1)
    for (const pole of poles) {
      const candidate = mixHexColors(pole, colour, step / 100);
      if (candidate !== null && passes(candidate)) return candidate;
    }
  return null;
}

/** The contrast of text on a theme made for more than the minimum. */
const highContrastMinimum = 7;

/** The contrast that the text of an accent must have on this theme. */
function textMinimum(tokens: ThemeTokens): number {
  return surfaceNames.every(
    (name) =>
      contrastRatio(tokens.textMuted, tokens[name]) >= highContrastMinimum,
  )
    ? highContrastMinimum
    : textContrastMinimum;
}

/** True when the accent text and its notice are readable on the theme. */
function readableText(tokens: ThemeTokens, accentText: string): boolean {
  const minimum = textMinimum(tokens);
  const next = { ...tokens, accentText };
  const notice = derivedValue(next, 'accentSurface');
  return (
    surfaceNames.every(
      (name) => contrastRatio(accentText, tokens[name]) >= minimum,
    ) &&
    [accentText, tokens.textStrong, tokens.textMuted].every(
      (text) => contrastRatio(text, notice) >= minimum,
    )
  );
}

const focusFills = [
  'overlayHover',
  'overlaySelected',
  'cardRaisedHover',
  'cardRaisedSelected',
] as const;

/** How much of the focus colour a selection and the match in use take. */
const focusTints = [0.22, 0.4];

/** The contrast of the text on each tint of the focus colour. */
function tintContrasts(tokens: ThemeTokens, focus: string): readonly number[] {
  return [tokens.background, tokens.surface, tokens.surfaceHover].flatMap(
    (page) =>
      focusTints.map((share) =>
        contrastRatio(tokens.text, mixHexColors(focus, page, share) ?? page),
      ),
  );
}

/**
 * True when the focus ring is visible and selected text can be read.
 *
 * Some themes miss a minimum on a tint or on a derived fill with their own
 * focus colour. An accent must then be as good as the theme.
 */
function readableFocus(tokens: ThemeTokens, ring: string): boolean {
  const own = tintContrasts(tokens, tokens.focus);
  return (
    surfaceNames.every(
      (name) => contrastRatio(ring, tokens[name]) >= uiContrastMinimum,
    ) &&
    focusFills.every((name) => {
      const fill = derivedValue(tokens, name);
      return (
        contrastRatio(ring, fill) >=
        Math.min(uiContrastMinimum, contrastRatio(tokens.focus, fill))
      );
    }) &&
    tintContrasts(tokens, ring).every(
      (contrast, index) =>
        contrast >= Math.min(textContrastMinimum, own[index] ?? 0),
    )
  );
}

/** True when a button with this fill stands on the page and can be read. */
function readableFill(
  tokens: ThemeTokens,
  fill: string,
  label: string,
): boolean {
  const hover = shiftAwayFrom(fill, tokens.background, fillHoverShift);
  const minimum = textMinimum(tokens);
  return (
    hover !== null &&
    contrastRatio(fill, tokens.background) >= uiContrastMinimum &&
    contrastRatio(hover, tokens.background) >
      contrastRatio(fill, tokens.background) &&
    contrastRatio(label, fill) >= minimum &&
    contrastRatio(label, hover) >= minimum
  );
}

/**
 * One theme with an accent on it.
 *
 * `accent` is the identifier of a named accent or a colour such as `#236b52`.
 * Any other value, such as an accent of a later release, answers the theme
 * unchanged. A colour that cannot pass on the theme keeps the value of the
 * theme, so the result is never harder to read than the theme.
 */
export function withAccent(theme: Theme, accent: string): Theme {
  const { tokens } = theme;
  const darkPage =
    relativeLuminance(tokens.background) < relativeLuminance(tokens.textStrong);
  const named = accents.find(({ id }) => id === accent);
  const seed = named?.[darkPage ? 'dark' : 'light'] ?? accent;
  if (parseHexColor(seed) === null) return theme;
  const poles = darkPage
    ? ([white, black] as const)
    : ([black, white] as const);
  const accentText =
    nearestPassing(seed, poles, (text) => readableText(tokens, text)) ??
    tokens.accentText;
  const focus =
    nearestPassing(seed, poles, (ring) => readableFocus(tokens, ring)) ??
    tokens.focus;
  const wanted = named?.quietFill ? tokens.textStrong : seed;
  // A dark label keeps a little of the hue, so it does not look like a hole.
  const label = darkPage ? (mixHexColors(wanted, black, 0.14) ?? black) : white;
  const accentFill = nearestPassing(wanted, poles, (fill) =>
    readableFill(tokens, fill, label),
  );
  return {
    ...theme,
    tokens: {
      ...tokens,
      accentText,
      focus,
      ...(accentFill === null ? {} : { accentFill, accentOnFill: label }),
    },
  };
}
