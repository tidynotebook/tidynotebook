/**
 * The text settings of a note, the accent of the app and the space in lists.
 *
 * The choice is kept on this device first, with the custom properties that it
 * sets, so the script of `apps/web/index.html` applies them before the first
 * paint and knows no rule of this file. The choice then goes to the account. A
 * device whose person never chose follows the account.
 *
 * Settings and an account with a choice of its own load this module. The first
 * screen of any other account never does.
 */
import {
  defaultDisplayPreferences,
  displayPreferencesOf,
  type DisplayPreferences,
  type LineWidth,
  type ListSpacing,
  type WritingFont,
} from '@tidynotebook/core';
import { infoTextProperty } from './first-paint.ts';
import {
  themeProperties,
  withAccent,
  type Theme,
  type ThemeFamily,
} from '@tidynotebook/ui';

/** The script of `apps/web/index.html` names the same key. */
export const displayStorageKey = 'notesapp.display';

const measures: Readonly<Record<LineWidth, number | null>> = {
  narrow: 34,
  standard: 40,
  wide: 52,
  full: null,
};

const families: Readonly<Record<WritingFont, string>> = {
  sans: 'var(--font-sans)',
  serif: 'var(--font-writing-serif)',
  legible: 'var(--font-writing-legible)',
  mono: 'var(--font-mono)',
};

/** The space above and below the text of a row, in steps of `--spacing`. */
const rows: Readonly<
  Record<ListSpacing, { readonly tree: number; readonly list: number }>
> = {
  compact: { tree: 0.5, list: 1 },
  standard: { tree: 1, list: 2 },
  roomy: { tree: 1.5, list: 3 },
};

/**
 * The custom properties of a choice.
 *
 * The measure grows with the size, so a line keeps its count of characters.
 */
export function displayProperties(
  display: DisplayPreferences,
): Readonly<Record<string, string>> {
  const scale = display.textSize / defaultDisplayPreferences.textSize;
  const measure = measures[display.lineWidth];
  const { tree, list } = rows[display.listSpacing];
  return {
    '--text-note': `${String(scale)}rem`,
    '--container-note':
      measure === null ? '100%' : `${String(measure * scale)}rem`,
    '--font-note': families[display.writingFont],
    '--spacing-tree-row': `calc(${String(tree)} * var(--spacing))`,
    '--spacing-list-row': `calc(${String(list)} * var(--spacing))`,
  };
}

/**
 * The custom properties that an accent changes on one theme.
 *
 * The page paints them over the theme, so the record of a device stays small.
 */
export function accentProperties(
  theme: Theme,
  accent: string,
): Readonly<Record<string, string>> {
  const plain = new Map(themeProperties(theme));
  const changed = themeProperties(withAccent(theme, accent)).filter(
    ([name, value]) => plain.get(name) !== value,
  );
  return changed.length === 0
    ? {}
    : {
        ...Object.fromEntries(changed),
        [infoTextProperty]: theme.tokens.accentText,
      };
}

export type DisplayChange = Partial<DisplayPreferences>;

type KeptDisplay = {
  readonly display: DisplayPreferences;
  /** True when the person chose the text settings on this device. */
  readonly chosen: boolean;
  /** True when the person chose the accent on this device. */
  readonly accentChosen: boolean;
  /** True when the person chose the space in lists on this device. */
  readonly spacingChosen: boolean;
};

/** Reads the kept choice, or `null` when this device holds none. */
export function keptDisplay(source: string | null): KeptDisplay | null {
  if (source === null) return null;
  try {
    const value: unknown = JSON.parse(source);
    if (value === null || typeof value !== 'object') return null;
    const members = new Map<string, unknown>(Object.entries(value));
    return {
      display: displayPreferencesOf(members.get('display')),
      chosen: members.get('chosen') === true,
      accentChosen: members.get('accentChosen') === true,
      spacingChosen: members.get('spacingChosen') === true,
    };
  } catch {
    return null;
  }
}

function readKept(): KeptDisplay | null {
  try {
    return keptDisplay(window.localStorage.getItem(displayStorageKey));
  } catch {
    return null;
  }
}

/** The settings of the account, under each one that this device chose. */
export function followedDisplay(
  kept: KeptDisplay | null,
  stored: DisplayPreferences,
): DisplayPreferences {
  if (kept === null) return stored;
  return {
    ...(kept.chosen ? kept.display : stored),
    accent: kept.accentChosen ? kept.display.accent : stored.accent,
    listSpacing: kept.spacingChosen
      ? kept.display.listSpacing
      : stored.listSpacing,
  };
}

let painted: DisplayPreferences | null = null;
const watchers = new Set<() => void>();

/** What this page painted last, or `null` before its first change. */
export function paintedDisplay(): DisplayPreferences | null {
  return painted;
}

/** Tells an open Settings page that the account painted another choice. */
export function watchDisplay(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}

/** Paints a choice and keeps it. False when this device cannot keep it. */
function apply(kept: KeptDisplay, family: ThemeFamily): boolean {
  const { display } = kept;
  const properties = displayProperties(display);
  const root = window.document.documentElement;
  const shown = family.variants.find(({ id }) => id === root.dataset.themeId);
  const moved = Object.entries(properties).filter(
    ([name, value]) => root.style.getPropertyValue(name) !== value,
  );
  for (const [name, value] of [
    ...moved,
    // Every colour, because the last accent can have changed other ones.
    ...(shown === undefined
      ? []
      : themeProperties(withAccent(shown, display.accent))),
  ])
    root.style.setProperty(name, value);
  if (shown !== undefined) {
    const info = accentProperties(shown, display.accent)[infoTextProperty];
    if (info === undefined) root.style.removeProperty(infoTextProperty);
    else root.style.setProperty(infoTextProperty, info);
  }
  painted = display;
  for (const changed of watchers) changed();
  try {
    window.localStorage.setItem(
      displayStorageKey,
      JSON.stringify({
        ...kept,
        properties,
        accents: Object.fromEntries(
          family.variants.map((theme) => [
            theme.id,
            accentProperties(theme, display.accent),
          ]),
        ),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Paints what this device chose, and the account for the rest. */
export function showDisplay(
  stored: DisplayPreferences | undefined,
  family: ThemeFamily,
): void {
  const kept = readKept();
  apply(
    {
      chosen: kept?.chosen === true,
      accentChosen: kept?.accentChosen === true,
      spacingChosen: kept?.spacingChosen === true,
      display:
        stored === undefined && kept !== null
          ? kept.display
          : followedDisplay(kept, displayPreferencesOf(stored)),
    },
    family,
  );
}

/** The choice in force on this device before the page painted another one. */
export function currentDisplay(
  stored: DisplayPreferences | undefined,
): DisplayPreferences {
  return followedDisplay(readKept(), displayPreferencesOf(stored));
}

/**
 * Paints a change of the person. False when this device cannot keep it.
 *
 * The record of the device wins over what this tab shows, because another tab
 * can have changed it.
 */
export function paintChange(
  current: DisplayPreferences,
  change: DisplayChange,
  family: ThemeFamily,
): boolean {
  const kept = readKept();
  const { accent, listSpacing, ...text } = change;
  return apply(
    {
      display: { ...current, ...kept?.display, ...change },
      chosen: kept?.chosen === true || Object.keys(text).length > 0,
      accentChosen: kept?.accentChosen === true || accent !== undefined,
      spacingChosen: kept?.spacingChosen === true || listSpacing !== undefined,
    },
    family,
  );
}
