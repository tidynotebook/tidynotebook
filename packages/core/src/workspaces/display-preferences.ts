/** How an account reads and writes a note, on every device. */

export const textSizeMinimum = 14;
export const textSizeMaximum = 24;
export const lineWidths = ['narrow', 'standard', 'wide', 'full'] as const;
export const writingFonts = ['sans', 'serif', 'legible', 'mono'] as const;

export type LineWidth = (typeof lineWidths)[number];
export type WritingFont = (typeof writingFonts)[number];

export type DisplayPreferences = {
  /** The size of the text of a note, in CSS pixels. */
  readonly textSize: number;
  readonly lineWidth: LineWidth;
  readonly writingFont: WritingFont;
};

export type DisplayPreferencesChange = {
  readonly textSize?: number | undefined;
  readonly lineWidth?: string | undefined;
  readonly writingFont?: string | undefined;
};

export const defaultDisplayPreferences: DisplayPreferences = {
  textSize: 16,
  lineWidth: 'standard',
  writingFont: 'sans',
};

/** True when the stylesheet already shows these settings. */
export function isDefaultDisplay(display: DisplayPreferences): boolean {
  return (
    display.textSize === defaultDisplayPreferences.textSize &&
    display.lineWidth === defaultDisplayPreferences.lineWidth &&
    display.writingFont === defaultDisplayPreferences.writingFont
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
  });
  const refused =
    (change.textSize !== undefined && next.textSize !== change.textSize) ||
    (change.lineWidth !== undefined && next.lineWidth !== change.lineWidth) ||
    (change.writingFont !== undefined &&
      next.writingFont !== change.writingFont);
  if (refused) return null;
  return next.textSize === current.textSize &&
    next.lineWidth === current.lineWidth &&
    next.writingFont === current.writingFont
    ? current
    : next;
}
