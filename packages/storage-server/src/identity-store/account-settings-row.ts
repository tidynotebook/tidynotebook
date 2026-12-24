/** The stored settings and the imported themes of one account. */
import {
  defaultSpellCheck,
  defaultTaskPreferences,
  defaultUsageAnalytics,
  displayPreferencesOf,
  isTaskListSorts,
  isThemeFamilyId,
  OperationalError,
  startViews,
  type AccountSettings,
  type AppearanceChoice,
  type ImportedPalette,
  type ImportedTheme,
  type Preferences,
} from '@tidynotebook/core';

/**
 * The family a row without a stored choice renders with.
 *
 * This is the third statement of the same fact. The client registry states it
 * in `defaultThemeFamilyId`, the `theme_family` column of `schema.ts` states
 * it as its default, and this constant answers a row that predates the column.
 * The three cannot read each other, because the server holds the family as an
 * opaque slug and never a colour, so they move together.
 */
const defaultThemeFamily = 'default';
const appearances: readonly AppearanceChoice[] = ['system', 'light', 'dark'];

function isAppearance(value: string): value is AppearanceChoice {
  return appearances.some((appearance) => appearance === value);
}

/** The string members of one stored colour group, or `null` for no group. */
function colourGroupOf(value: unknown): Record<string, string> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return null;
  const colours: Record<string, string> = {};
  for (const [name, colour] of Object.entries(value)) {
    if (typeof colour !== 'string') return null;
    colours[name] = colour;
  }
  return colours;
}

/** Narrows one stored palette. A palette that is present must be whole. */
function paletteOf(value: unknown): ImportedPalette | null {
  if (value === undefined) return null;
  const members =
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? new Map(Object.entries(value))
      : null;
  const tokens = colourGroupOf(members?.get('tokens'));
  const syntax = colourGroupOf(members?.get('syntax'));
  if (tokens === null || syntax === null)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: an imported theme row holds a palette of another shape.',
    );
  return { tokens, syntax };
}

/** Narrows one theme of the JSON list of `settings()`. */
function themeRowOf(entry: unknown): {
  id: string;
  name: string;
  palettes: unknown;
} {
  const members =
    entry !== null && typeof entry === 'object' && !Array.isArray(entry)
      ? new Map<string, unknown>(Object.entries(entry))
      : new Map<string, unknown>();
  const id = members.get('id');
  const name = members.get('name');
  if (typeof id !== 'string' || typeof name !== 'string')
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: an imported theme row holds no identifier or no name.',
    );
  return { id, name, palettes: members.get('palettes') };
}

/** Narrows the stored palettes of one imported theme. */
export function importedThemeOf(row: {
  id: string;
  name: string;
  palettes: unknown;
}): ImportedTheme {
  const palettes =
    row.palettes !== null &&
    typeof row.palettes === 'object' &&
    !Array.isArray(row.palettes)
      ? new Map(Object.entries(row.palettes))
      : new Map<string, unknown>();
  return {
    themeId: row.id,
    name: row.name,
    light: paletteOf(palettes.get('light')),
    dark: paletteOf(palettes.get('dark')),
  };
}

export type PreferenceRow = {
  theme: string | null;
  theme_family: string | null;
  spell_check: boolean | null;
  usage_analytics: boolean | null;
  usage_analytics_since: Date | null;
  usage_analytics_period: string | null;
  start_view: string | null;
  display: unknown;
  time_zone: string | null;
  time_zone_automatic: boolean | null;
  automatic_reminder_minutes: number | null;
  task_show_name: boolean | null;
  task_all_workspaces: boolean | null;
  task_list_sorts: unknown;
  task_preference_version: number | null;
};

export const preferenceColumns = `p.theme, p.theme_family, p.spell_check, p.start_view, p.display,
  p.usage_analytics, p.usage_analytics_period, p.time_zone,
  p.time_zone_automatic, p.automatic_reminder_minutes, p.task_all_workspaces,
  p.task_list_sorts, p.task_show_name, p.task_preference_version`;

export function storedPreferences(
  row: PreferenceRow | undefined,
  accountId: string,
): Preferences {
  return {
    appearance: asAppearance(row?.theme ?? 'system'),
    themeFamily: asThemeFamily(row?.theme_family ?? defaultThemeFamily),
    spellCheck: row?.spell_check ?? defaultSpellCheck,
    usageAnalytics: row?.usage_analytics ?? defaultUsageAnalytics,
    // An account without a settings row has had no opt-in. Its id names
    // its period, as in notesapp_usage_analytics_allowed_accounts.
    usageAnalyticsPeriod: row?.usage_analytics_period ?? accountId,
    startView: startViews.find((view) => view === row?.start_view) ?? null,
    display: displayPreferencesOf(row?.display),
    tasks:
      row?.task_preference_version == null
        ? defaultTaskPreferences
        : {
            timeZone: row.time_zone,
            timeZoneAutomatic: row.time_zone_automatic ?? true,
            showTaskName: row.task_show_name ?? true,
            allWorkspaces: row.task_all_workspaces ?? false,
            listSorts: isTaskListSorts(row.task_list_sorts)
              ? row.task_list_sorts
              : {},
            automaticReminderMinutes: row.automatic_reminder_minutes,
            version: row.task_preference_version,
          },
  };
}

/**
 * Narrows a stored appearance string. An unexpected value falls back to
 * system, so a row written by another release still renders.
 */
function asAppearance(value: string): AppearanceChoice {
  return isAppearance(value) ? value : 'system';
}

/**
 * Narrows a stored theme family string.
 *
 * The palette registry lives in the browser package, so the store checks the
 * slug shape only and lets the client fall back when it does not know the
 * family.
 */
function asThemeFamily(value: string): string {
  return isThemeFamilyId(value) ? value : defaultThemeFamily;
}

export type SettingsRow = PreferenceRow & { themes: unknown };

// One statement reads one snapshot, so a theme that a delete removes during
// the read is gone from the list and from the family alike.
export const settingsQuery = (account: string): string =>
  `select ${preferenceColumns},
          coalesce((select json_agg(json_build_object(
                             'id', t.id, 'name', t.name, 'palettes', t.palettes)
                           order by t.created_at, t.id)
                      from account_themes t where t.account_id = a.account_id),
                   '[]'::json) as themes
     from (select ${account} as account_id) a
     left join account_preferences p on p.account_id = a.account_id`;

export function accountSettingsOf(
  row: SettingsRow | undefined,
  accountId: string,
): AccountSettings {
  const themes = Array.isArray(row?.themes) ? row.themes : [];
  return {
    ...storedPreferences(row, accountId),
    themes: themes.map((entry: unknown) => importedThemeOf(themeRowOf(entry))),
  };
}
