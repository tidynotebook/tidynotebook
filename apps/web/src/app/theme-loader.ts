import { track } from '../lib/product-analytics.ts';
import { loadUntilReady } from '../lib/load-until-ready.ts';
import { whenIdle } from '../lib/when-idle.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Preferences } from '@tidynotebook/api-client';
import { changePreferences } from './shown-account.ts';
import { isDefaultDisplay, isThemeFamilyId } from '@tidynotebook/core';
import {
  appearanceStorageKey,
  defaultThemeFamilyId,
  importedFamilyPrefix,
  parseAppearanceChoice,
  resolveAppearance,
  themeFamilyStorageKey,
  type AppearanceChoice,
} from '@tidynotebook/ui';
import { subscribeToSystemTheme, systemPrefersDark } from '../platform.ts';
import type { ThemePainter } from './theme-painter.ts';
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
  const themes = stored?.themes ?? null;
  const [first] = useState({ familyId: storedFamilyId, resolved });
  const [painter, setPainter] = useState<ThemePainter | null>(null);
  const [shown, setShown] = useState({
    wanted: storedFamilyId,
    familyId: storedFamilyId,
    confirmed: false,
  });
  const isShown = shown.wanted === storedFamilyId;
  // A family that names nothing shows the default family.
  const familyId = isShown ? shown.familyId : storedFamilyId;
  // Only the themes of the account prove that the server takes the family.
  const confirmedFamilyId = isShown && shown.confirmed ? familyId : null;

  // The first paint already shows the choice of this device, so the painter
  // waits for an idle page. Another choice needs it now, and so does an
  // imported theme, which the account can have changed or removed.
  const needsPainter =
    storedFamilyId.startsWith(importedFamilyPrefix) ||
    storedFamilyId !== first.familyId ||
    resolved !== first.resolved;
  useEffect(() => {
    if (painter !== null) return;
    const load = (): (() => void) =>
      loadUntilReady(
        () => import('./theme-painter.ts'),
        ({ createThemePainter }) =>
          setPainter(() => createThemePainter(first.familyId)),
      );
    if (needsPainter) return load();
    let cancel = whenIdle(() => {
      cancel = load();
    });
    return () => cancel();
  }, [painter, needsPainter, first]);

  useEffect(() => {
    if (painter === null) return;
    setShown({
      wanted: storedFamilyId,
      familyId: painter({
        themes,
        familyId: storedFamilyId,
        appearance: resolved,
      }),
      confirmed: themes !== null,
    });
  }, [painter, themes, storedFamilyId, resolved]);

  useEffect(() => {
    return subscribeToSystemTheme(setPrefersDark);
  }, []);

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

  useEffect(() => {
    if (stored === null) return;
    const { display } = stored;
    if (
      readSetting('notesapp.display') !== null ||
      (display !== undefined && !isDefaultDisplay(display))
    )
      void import('./display-sync.ts').then(
        ({ syncDisplay }) => syncDisplay(stored, storedFamilyId),
        // The next start of the app follows the account again.
        () => undefined,
      );
  }, [stored, storedFamilyId]);

  const store = useCallback(
    (nextChoice: AppearanceChoice, nextFamily: string | null): boolean => {
      try {
        window.localStorage.setItem(appearanceStorageKey, nextChoice);
        if (nextFamily !== null)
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
    (nextChoice: AppearanceChoice, nextFamily: string | null): void => {
      if (!store(nextChoice, nextFamily)) return;
      async function sync(): Promise<void> {
        const result = await changePreferences({
          appearance: nextChoice,
          ...(nextFamily === null ? {} : { themeFamily: nextFamily }),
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
      // The server refuses the whole change when the account does not have the
      // family, so an unproven family stays out of it.
      publish(next, confirmedFamilyId);
      track('settings.changed', { setting: 'appearance' });
    },
    [publish, confirmedFamilyId],
  );

  const setFamily = useCallback(
    (next: string) => {
      setFamilyState(next);
      publish(choice, next);
      track('settings.changed', { setting: 'theme_family' });
    },
    [publish, choice],
  );

  return useMemo(
    () => ({
      choice,
      resolved,
      familyId,
      setChoice,
      setFamily,
      syncError,
    }),
    [choice, resolved, familyId, setChoice, setFamily, syncError],
  );
}
