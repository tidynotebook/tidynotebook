/**
 * The text settings of a note and the accent of the app.
 *
 * The choice is kept on this device first, with the custom properties that it
 * sets, so the script of `apps/web/index.html` applies them before the first
 * paint and knows no rule of this file. The choice then goes to the account. A
 * device whose person never chose follows the account.
 *
 * Settings and an account with a choice of its own load this module. The first
 * screen of any other account never does.
 */
import { updatePreferences, type Preferences } from '@tidynotebook/api-client';
import {
  defaultDisplayPreferences,
  displayPreferencesOf,
  type DisplayPreferences,
  type LineWidth,
  type WritingFont,
} from '@tidynotebook/core';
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
  return {
    '--text-note': `${String(scale)}rem`,
    '--container-note':
      measure === null ? '100%' : `${String(measure * scale)}rem`,
    '--font-note': families[display.writingFont],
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
  return Object.fromEntries(
    themeProperties(withAccent(theme, accent)).filter(
      ([name, value]) => plain.get(name) !== value,
    ),
  );
}

export type DisplayChange = Partial<DisplayPreferences>;

type KeptDisplay = {
  readonly display: DisplayPreferences;
  /** True when the person chose the text settings on this device. */
  readonly chosen: boolean;
  /** True when the person chose the accent on this device. */
  readonly accentChosen: boolean;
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
  painted = display;
  for (const changed of watchers) changed();
  // An open editor measures its lines again on a resize and on nothing that a
  // change of a custom property causes.
  if (moved.length > 0) window.dispatchEvent(new Event('resize'));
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

/** Paints a change of the person. False when this device cannot keep it. */
export function paintChange(
  current: DisplayPreferences,
  change: DisplayChange,
  family: ThemeFamily,
): boolean {
  const kept = readKept();
  const { accent, ...text } = change;
  return apply(
    {
      display: { ...current, ...change },
      chosen: kept?.chosen === true || Object.keys(text).length > 0,
      accentChosen: kept?.accentChosen === true || accent !== undefined,
    },
    family,
  );
}

/** Where the section that made a change hears how it went. */
export type DisplayReport = {
  readonly onStored: (preferences: Preferences) => void;
  readonly onProblem: (message: string | null) => void;
};

/**
 * Sends the changes to the account, one request at a time.
 *
 * A person steps through sizes faster than a request answers. The last choice
 * is the one that counts, so the choices between two requests are not sent.
 * Only the changed members go, so a device that keeps its own text size does
 * not replace the one of the account when the person changes the accent. A
 * change that did not arrive goes again with the next one.
 */
export function displaySync(
  send: (change: DisplayChange) => Promise<Preferences | undefined>,
): (change: DisplayChange, report: DisplayReport) => void {
  let unsent: DisplayChange = {};
  let waiting: DisplayReport | null = null;
  let running = false;
  async function run(): Promise<void> {
    running = true;
    while (waiting !== null) {
      const { onStored, onProblem }: DisplayReport = waiting;
      const change = unsent;
      waiting = null;
      unsent = {};
      const stored = await send(change).catch(() => undefined);
      if (stored === undefined) unsent = { ...change, ...unsent };
      if (waiting !== null) continue;
      if (stored !== undefined) onStored(stored);
      onProblem(
        stored === undefined
          ? 'The change is set on this device but not on your account yet.'
          : null,
      );
    }
    running = false;
  }
  return (change, report) => {
    unsent = { ...unsent, ...change };
    waiting = report;
    if (!running) void run();
  };
}

/** The one queue of the app, because two sections change the same record. */
export const syncDisplay = displaySync(async (display) => {
  const { data } = await updatePreferences({ body: { display } });
  return data;
});
