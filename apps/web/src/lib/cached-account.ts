import type { Account, ImportedTheme } from '@tidynotebook/api-client';
import {
  defaultSpellCheck,
  defaultTaskPreferences,
  isTaskListSorts,
} from '@tidynotebook/core';
import { defaultThemeFamilyId } from '@tidynotebook/ui';
import { openMonth } from './monthly-limits.ts';

/**
 * Reads one member of an unknown stored value.
 *
 * Only own enumerable members count, so an inherited member of a value that
 * another page of this origin wrote cannot pass a check.
 */
function readProperty(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  const record: Record<string, unknown> = Object.fromEntries(
    Object.entries(value),
  );
  return record[key];
}

/** Whether a value is an object that holds only texts. */
function holdsTexts(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.values(value).every((member) => typeof member === 'string')
  );
}

/**
 * Whether a cached value has the shape of an imported theme.
 *
 * The colours are not checked here. `importedFamilies` passes each theme
 * through the reader of a theme file before the page offers or paints it.
 */
function isCachedTheme(value: unknown): value is ImportedTheme {
  const themeId = readProperty(value, 'themeId');
  return (
    typeof themeId === 'string' &&
    themeId !== '' &&
    typeof readProperty(value, 'name') === 'string' &&
    ['light', 'dark'].every((appearance) => {
      const palette = readProperty(value, appearance);
      return (
        palette === undefined ||
        (holdsTexts(readProperty(palette, 'tokens')) &&
          holdsTexts(readProperty(palette, 'syntax')))
      );
    })
  );
}

/** The imported themes of a cached account. */
function cachedThemes(value: unknown): ImportedTheme[] {
  return Array.isArray(value) ? value.filter(isCachedTheme) : [];
}

/**
 * The controls of a cached account, read again from browser storage.
 *
 * Only the standing and the removal time change what this device shows, so
 * the other members take the values of an installation that sets nothing.
 */
function cachedControls(value: unknown, limit: unknown): Account['controls'] {
  const removalAt = readProperty(value, 'removalAt');
  const revision = readProperty(value, 'revision');
  return {
    revision:
      typeof revision === 'number' && Number.isSafeInteger(revision)
        ? revision
        : 1,
    standing:
      readProperty(value, 'standing') === 'locked' ? 'locked' : 'active',
    removalAt: typeof removalAt === 'string' ? removalAt : null,
    trialEndsAt:
      typeof readProperty(value, 'trialEndsAt') === 'string'
        ? String(readProperty(value, 'trialEndsAt'))
        : null,
    trialState:
      readProperty(value, 'trialState') === 'active'
        ? 'active'
        : readProperty(value, 'trialState') === 'expired'
          ? 'expired'
          : readProperty(value, 'trialState') === 'ended'
            ? 'ended'
            : 'none',
    limitBytes: typeof limit === 'number' ? limit : 0,
    textLimitBytes: null,
    publishedTransferLimitBytes: null,
    downloadLimitBytes: null,
    memberLimit: null,
    features: { teams: true, collaboration: true },
  };
}

/** Reads only a previously validated account shape from browser storage. */
export function readCachedAccount(source: string): Account | null {
  try {
    const value: unknown = JSON.parse(source);
    if (value === null || typeof value !== 'object') return null;
    const row: Record<string, unknown> = Object.fromEntries(
      Object.entries(value),
    );
    const appearance = readProperty(row['preferences'], 'appearance');
    const themeFamily = readProperty(row['preferences'], 'themeFamily');
    const spellCheck = readProperty(row['preferences'], 'spellCheck');
    const usageAnalytics = readProperty(row['preferences'], 'usageAnalytics');
    const startView = readProperty(row['preferences'], 'startView');
    const listSorts = readProperty(
      readProperty(row['preferences'], 'tasks'),
      'listSorts',
    );
    if (
      typeof row['accountId'] !== 'string' ||
      !['system', 'light', 'dark'].includes(String(appearance))
    )
      return null;
    const email = row['email'];
    const name = row['name'];
    if (email !== undefined && email !== null && typeof email !== 'string')
      return null;
    if (name !== undefined && name !== null && typeof name !== 'string')
      return null;
    // An account cached by an earlier release holds no installation role and
    // no storage. It reads as a member with unknown usage until the server
    // answers, so no administrator screen opens from a stale cache.
    const role = row['installationRole'];
    const used = readProperty(row['storage'], 'usedBytes');
    const limit = readProperty(row['storage'], 'limitBytes');
    return {
      accountId: row['accountId'],
      email: email ?? null,
      name: name ?? null,
      installationRole: role === 'administrator' ? 'administrator' : 'member',
      storage: {
        usedBytes: typeof used === 'number' ? used : 0,
        limitBytes: typeof limit === 'number' ? limit : 0,
      },
      preferences: {
        appearance:
          appearance === 'light' || appearance === 'dark'
            ? appearance
            : 'system',
        themeFamily:
          typeof themeFamily === 'string' && themeFamily !== ''
            ? themeFamily
            : defaultThemeFamilyId,
        // An account cached by an earlier release holds no spell check.
        spellCheck:
          typeof spellCheck === 'boolean' ? spellCheck : defaultSpellCheck,
        // An account cached by an earlier release holds no analytics choice.
        // It counts as no until the next read of the account answers it, so
        // a cache can never send an event that the account refused.
        usageAnalytics: usageAnalytics === true,
        startView:
          startView === 'tasks' ||
          startView === 'daily-note' ||
          startView === 'notes'
            ? startView
            : null,
        themes: cachedThemes(readProperty(row['preferences'], 'themes')),
        ...(isTaskListSorts(listSorts) && {
          tasks: { ...defaultTaskPreferences, listSorts },
        }),
      },
      // Only the server asks for consent. A device that starts offline opens
      // its notes, and the next read of the account answers the state.
      consentRequired: false,
      // An account cached by an earlier release holds no controls. It reads
      // as active with no new limit until the server answers, and a cached
      // locked account stays locked.
      controls: cachedControls(row['controls'], limit),
      // A closure of the month that this device kept can be over, so a
      // cached account states none until the server answers.
      month: openMonth(new Date()),
      accountPortal: row['accountPortal'] === true,
    };
  } catch {
    return null;
  }
}
