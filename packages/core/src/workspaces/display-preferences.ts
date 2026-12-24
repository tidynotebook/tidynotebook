/** How the app looks to an account, on every device. */

export const textSizeMinimum = 14;
export const textSizeMaximum = 24;
export const lineWidths = ['narrow', 'standard', 'wide', 'full'] as const;
export const writingFonts = ['sans', 'serif', 'legible', 'mono'] as const;

export const listSpacings = ['compact', 'standard', 'roomy'] as const;

export type LineWidth = (typeof lineWidths)[number];
export type WritingFont = (typeof writingFonts)[number];
export type ListSpacing = (typeof listSpacings)[number];

export type DisplayPreferences = {
  /** The size of the text of a note, in CSS pixels. */
  readonly textSize: number;
  readonly lineWidth: LineWidth;
  readonly writingFont: WritingFont;
  /** `theme`, the name of an accent, or a colour such as `#236b52`. */
  readonly accent: string;
  /** The space between the rows of a list. */
  readonly listSpacing: ListSpacing;
};

export type DisplayPreferencesChange = {
  readonly textSize?: number | undefined;
  readonly lineWidth?: string | undefined;
  readonly writingFont?: string | undefined;
  readonly accent?: string | undefined;
  readonly listSpacing?: string | undefined;
};

export const defaultDisplayPreferences: DisplayPreferences = {
  textSize: 16,
  lineWidth: 'standard',
  writingFont: 'sans',
  accent: 'theme',
  listSpacing: 'standard',
};

/** True when the stylesheet already shows these settings. */
export function isDefaultDisplay(display: DisplayPreferences): boolean {
  return (
    display.textSize === defaultDisplayPreferences.textSize &&
    display.lineWidth === defaultDisplayPreferences.lineWidth &&
    display.writingFont === defaultDisplayPreferences.writingFont &&
    display.accent === defaultDisplayPreferences.accent &&
    display.listSpacing === defaultDisplayPreferences.listSpacing
  );
}

function isTextSize(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= textSizeMinimum &&
    value <= textSizeMaximum
  );
}

/**
 * The names of the accents belong to the client that draws them. A client
 * shows the colours of the theme for a name that it does not know.
 */
function isAccent(value: unknown): value is string {
  return (
    typeof value === 'string' && /^(?:#[0-9a-f]{6}|[a-z]{1,20})$/.test(value)
  );
}

/**
 * Narrows a stored value member by member.
 *
 * A row can come from a release that knows other choices, so an unknown
 * member takes its default and the others keep their value.
 */
export function displayPreferencesOf(value: unknown): DisplayPreferences {
  const members = new Map<string, unknown>(
    value !== null && typeof value === 'object' ? Object.entries(value) : [],
  );
  const textSize = members.get('textSize');
  const accent = members.get('accent');
  return {
    textSize: isTextSize(textSize)
      ? textSize
      : defaultDisplayPreferences.textSize,
    lineWidth:
      lineWidths.find((width) => width === members.get('lineWidth')) ??
      defaultDisplayPreferences.lineWidth,
    writingFont:
      writingFonts.find((font) => font === members.get('writingFont')) ??
      defaultDisplayPreferences.writingFont,
    accent: isAccent(accent) ? accent : defaultDisplayPreferences.accent,
    listSpacing:
      listSpacings.find((spacing) => spacing === members.get('listSpacing')) ??
      defaultDisplayPreferences.listSpacing,
  };
}

/** Applies a change, or answers `null` when a member of it is not valid. */
export function changedDisplayPreferences(
  current: DisplayPreferences,
  change: DisplayPreferencesChange,
): DisplayPreferences | null {
  const next = displayPreferencesOf({
    textSize: change.textSize ?? current.textSize,
    lineWidth: change.lineWidth ?? current.lineWidth,
    writingFont: change.writingFont ?? current.writingFont,
    accent: change.accent ?? current.accent,
    listSpacing: change.listSpacing ?? current.listSpacing,
  });
  const refused =
    (change.textSize !== undefined && next.textSize !== change.textSize) ||
    (change.lineWidth !== undefined && next.lineWidth !== change.lineWidth) ||
    (change.writingFont !== undefined &&
      next.writingFont !== change.writingFont) ||
    (change.accent !== undefined && next.accent !== change.accent) ||
    (change.listSpacing !== undefined &&
      next.listSpacing !== change.listSpacing);
  if (refused) return null;
  return next.textSize === current.textSize &&
    next.lineWidth === current.lineWidth &&
    next.writingFont === current.writingFont &&
    next.accent === current.accent &&
    next.listSpacing === current.listSpacing
    ? current
    : next;
}
