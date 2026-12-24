import { track } from '../lib/product-analytics.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { updatePreferences, type Preferences } from '@tidynotebook/api-client';
import { isDefaultDisplay, isThemeFamilyId } from '@tidynotebook/core';
import {
  appearanceStorageKey,
  applyThemeToDocument,
  defaultThemeFamilyId,
  parseAppearanceChoice,
  resolveAppearance,
  themeFamilyStorageKey,
  themeOfFamily,
  type AppearanceChoice,
  type ThemeFamily,
} from '@tidynotebook/ui';
import {
  importedPaletteStorageKey,
  inlineImportedFamily,
  keptImportedFamily,
  paintKeptAccent,
} from '../lib/first-paint.ts';
import {
  chooseableFamilies,
  familyAmong,
  importedFamilies,
  isImportedFamilyId,
} from '../lib/imported-themes.ts';
import { subscribeToSystemTheme, systemPrefersDark } from '../platform.ts';
import type { ThemeValue } from './theme-context.ts';

/** Reads one local settings value without trusting its shape. */
function readSetting(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Reads a stored family identifier by its shape alone.
 *
 * An imported theme arrives with the account after the first render, so the
 * registry cannot decide yet. A family that names nothing paints the default
 * family, and the effective family is decided when the families are known.
 */
function parseFamilySetting(value: string | null | undefined): string {
  return typeof value === 'string' && isThemeFamilyId(value)
    ? value
    : defaultThemeFamilyId;
}

/**
 * Owns the appearance choice and the theme family.
 *
 * Both are stored locally first so the next paint is already correct, then
 * synced to the account in the background without delaying the local change.
 * A failed sync keeps the local choice and reports it; it never rolls the
 * visible theme back. A device that has never chosen adopts the settings of
 * the account, so a second device opens in the palette of the first.
 */
export function useThemeLoader(stored: Preferences | null): ThemeValue {
  const [choice, setChoiceState] = useState<AppearanceChoice>(() =>
    parseAppearanceChoice(readSetting(appearanceStorageKey)),
  );
  const [storedFamilyId, setFamilyState] = useState<string>(() =>
    parseFamilySetting(readSetting(themeFamilyStorageKey)),
  );
  const [prefersDark, setPrefersDark] = useState<boolean>(systemPrefersDark);
  const [syncError, setSyncError] = useState<string | null>(null);
  const resolved = resolveAppearance(choice, prefersDark);
  // Until the account answers, the imported theme that this device chose
  // stands in for the themes of the account, so the page keeps the palette of
  // the first paint.
  const [kept] = useState<ThemeFamily | null>(() =>
    keptImportedFamily(
      readSetting(importedPaletteStorageKey),
      parseFamilySetting(readSetting(themeFamilyStorageKey)),
    ),
  );
  const families = useMemo(
    () =>
      chooseableFamilies(
        stored === null
          ? kept === null
            ? []
            : [kept]
          : importedFamilies(stored.themes),
      ),
    [stored, kept],
  );
  const family = familyAmong(families, storedFamilyId);
  const familyId = family.id;
  const theme = themeOfFamily(family, resolved);

  // The script of the first paint reads the chosen imported theme from this
  // device, because the account arrives after it.
  useEffect(() => {
    try {
      if (isImportedFamilyId(family.id))
        window.localStorage.setItem(
          importedPaletteStorageKey,
          inlineImportedFamily(family),
        );
      else window.localStorage.removeItem(importedPaletteStorageKey);
    } catch {
      // The palette still applies below. Only the next first paint differs.
    }
  }, [family]);

  useEffect(() => {
    return subscribeToSystemTheme(setPrefersDark);
  }, []);

  useEffect(() => {
    applyThemeToDocument(theme);
    paintKeptAccent(readSetting('notesapp.display'), theme.id);
  }, [theme]);

  // The account settings arrive after the first paint. They apply only when
  // this device never chose, so a local choice is never overwritten by an
  // older one from the account.
  useEffect(() => {
    if (stored === null) return;
    if (readSetting(appearanceStorageKey) === null)
      setChoiceState(parseAppearanceChoice(stored.appearance));
    if (readSetting(themeFamilyStorageKey) === null)
      setFamilyState(parseFamilySetting(stored.themeFamily));
  }, [stored]);

  const display = stored?.display;
  useEffect(() => {
    if (
      readSetting('notesapp.display') !== null ||
      (display !== undefined && !isDefaultDisplay(display))
    )
      void import('../lib/display-settings.ts').then(
        ({ showDisplay }) => showDisplay(display, family),
        // The next start of the app follows the account again.
        () => undefined,
      );
  }, [display, family]);

  const store = useCallback(
    (nextChoice: AppearanceChoice, nextFamily: string): boolean => {
      try {
        window.localStorage.setItem(appearanceStorageKey, nextChoice);
        window.localStorage.setItem(themeFamilyStorageKey, nextFamily);
        return true;
      } catch {
        setSyncError('The theme could not be stored on this device.');
        return false;
      }
    },
    [],
  );

  const publish = useCallback(
    (nextChoice: AppearanceChoice, nextFamily: string): void => {
      if (!store(nextChoice, nextFamily)) return;
      async function sync(): Promise<void> {
        const result = await updatePreferences({
          body: { appearance: nextChoice, themeFamily: nextFamily },
        });
        if (result.error !== undefined)
          setSyncError(
            'The theme is set on this device but not on your account yet.',
          );
        else setSyncError(null);
      }
      void sync();
    },
    [store],
  );

  const setChoice = useCallback(
    (next: AppearanceChoice) => {
      setChoiceState(next);
      publish(next, familyId);
      track('settings.changed', { setting: 'appearance' });
    },
    [publish, familyId],
  );

  const setFamily = useCallback(
    (next: string) => {
      const known = familyAmong(families, next).id;
      setFamilyState(known);
      publish(choice, known);
      track('settings.changed', { setting: 'theme_family' });
    },
    [publish, choice, families],
  );

  return useMemo(
    () => ({
      choice,
      resolved,
      familyId,
      families,
      theme,
      setChoice,
      setFamily,
      syncError,
    }),
    [
      choice,
      resolved,
      familyId,
      families,
      theme,
      setChoice,
      setFamily,
      syncError,
    ],
  );
}
