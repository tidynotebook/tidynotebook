/** How the app looks to an account, on every device. */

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
