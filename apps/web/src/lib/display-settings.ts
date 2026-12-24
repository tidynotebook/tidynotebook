/**
 * The size, the measure and the typeface of the text of a note.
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

type KeptDisplay = {
  readonly display: DisplayPreferences;
  /** True when the person chose on this device. */
  readonly chosen: boolean;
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
function apply(display: DisplayPreferences, chosen: boolean): boolean {
  const properties = displayProperties(display);
  const { style } = window.document.documentElement;
  for (const [name, value] of Object.entries(properties))
    style.setProperty(name, value);
  painted = display;
  for (const changed of watchers) changed();
  try {
    window.localStorage.setItem(
      displayStorageKey,
      JSON.stringify({ display, chosen, properties }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Follows the account on a device whose person never chose. */
export function followAccountDisplay(stored: DisplayPreferences): void {
  if (readKept()?.chosen !== true) apply(displayPreferencesOf(stored), false);
}

/** The choice in force on this device before the page painted another one. */
export function currentDisplay(
  stored: DisplayPreferences | undefined,
): DisplayPreferences {
  return readKept()?.display ?? displayPreferencesOf(stored);
}

export type DisplayChange = Partial<DisplayPreferences>;

/** Paints a change of the person. False when this device cannot keep it. */
export function paintChange(
  current: DisplayPreferences,
  change: DisplayChange,
): boolean {
  return apply({ ...current, ...change }, true);
}

/**
 * Sends the changes to the account, one request at a time.
 *
 * A person steps through sizes faster than a request answers, so the changes
 * between two requests go together and the last value of each member counts.
 * Only the changed members go: a browser can hold the choices of another
 * person, and they do not belong to this account. A change that did not arrive
 * goes again with the next one.
 */
export function displaySync(
  onStored: (preferences: Preferences) => void,
  onProblem: (message: string | null) => void,
  send: (
    change: DisplayChange,
  ) => Promise<Preferences | undefined> = sendDisplay,
): (change: DisplayChange) => void {
  let unsent: DisplayChange | null = null;
  let failed: DisplayChange = {};
  let running = false;
  async function run(): Promise<void> {
    running = true;
    while (unsent !== null) {
      const change: DisplayChange = { ...failed, ...unsent };
      unsent = null;
      const stored = await send(change).catch(() => undefined);
      failed = stored === undefined ? change : {};
      if (unsent !== null) continue;
      if (stored !== undefined) onStored(stored);
      onProblem(
        stored === undefined
          ? 'The text settings are set on this device but not on your account yet.'
          : null,
      );
    }
    running = false;
  }
  return (change) => {
    unsent = { ...unsent, ...change };
    if (!running) void run();
  };
}

async function sendDisplay(
  display: DisplayChange,
): Promise<Preferences | undefined> {
  const { data } = await updatePreferences({ body: { display } });
  return data;
}
