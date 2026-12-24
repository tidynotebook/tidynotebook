import {
  importedFamilyOf,
  type AccountSettings,
  type AccountTransaction,
  type ImportedPalette,
  type ImportedTheme,
  type Preferences,
} from '@tidynotebook/core';
import type pg from 'pg';
import { readTaskTimeZones, storedTaskZone } from '../task-time-zones.ts';
import {
  accountSettingsOf,
  importedThemeOf,
  preferenceColumns,
  settingsQuery,
  storedPreferences,
  type PreferenceRow,
  type SettingsRow,
} from './account-settings-row.ts';
import { assertUuid } from './stored-values.ts';

/** Reads the time zones that the database knows. */
export type TaskTimeZones = (
  client: pg.PoolClient,
) => Promise<ReadonlyMap<string, string>>;

/** Reads the time zones once and keeps them for the later calls. */
export function cachedTaskTimeZones(): TaskTimeZones {
  let zones: ReadonlyMap<string, string> | undefined;
  return async (client) => (zones ??= await readTaskTimeZones(client));
}

/** The preferences and the imported themes of the account. */
export function accountSettings(
  client: pg.PoolClient,
  accountId: string,
  taskTimeZones: TaskTimeZones,
): Pick<
  AccountTransaction,
  | 'preferences'
  | 'themes'
  | 'settings'
  | 'lockSettings'
  | 'addTheme'
  | 'removeTheme'
  | 'savePreferences'
> {
  return {
    async preferences(): Promise<Preferences> {
      const rows = await client.query<PreferenceRow>(
        `select ${preferenceColumns} from account_preferences p where p.account_id=$1`,
        [accountId],
      );
      return storedPreferences(rows.rows[0], accountId);
    },

    async themes(): Promise<readonly ImportedTheme[]> {
      const rows = await client.query<{
        id: string;
        name: string;
        palettes: unknown;
      }>(
        `select id, name, palettes from account_themes
             where account_id = $1 order by created_at, id`,
        [accountId],
      );
      return rows.rows.map(importedThemeOf);
    },

    async settings(): Promise<AccountSettings> {
      const rows = await client.query<SettingsRow>(settingsQuery('$1::uuid'), [
        accountId,
      ]);
      return accountSettingsOf(rows.rows[0], accountId);
    },

    async lockSettings(): Promise<void> {
      // A theme hangs from the settings row, so the row exists before the
      // first theme, and its lock orders two writes of one account.
      await client.query(
        `insert into account_preferences (account_id) values ($1)
             on conflict (account_id) do nothing`,
        [accountId],
      );
      await client.query(
        'select account_id from account_preferences where account_id = $1 for update',
        [accountId],
      );
    },

    async addTheme(theme: ImportedTheme): Promise<void> {
      assertUuid(theme.themeId, 'the theme');
      const palettes: Record<string, ImportedPalette> = {};
      if (theme.light !== null) palettes['light'] = theme.light;
      if (theme.dark !== null) palettes['dark'] = theme.dark;
      await client.query(
        `insert into account_themes (id, account_id, name, palettes)
             values ($1, $2, $3, $4::jsonb)`,
        [theme.themeId, accountId, theme.name, JSON.stringify(palettes)],
      );
    },

    async removeTheme(themeId: string): Promise<boolean> {
      assertUuid(themeId, 'the theme');
      const removed = await client.query(
        'delete from account_themes where id = $1 and account_id = $2',
        [themeId, accountId],
      );
      if (removed.rowCount !== 1) return false;
      // A setting that names the family of the theme takes the column
      // default, the one default family.
      await client.query(
        `update account_preferences set theme_family = default, updated_at = now()
             where account_id = $1 and theme_family = $2`,
        [accountId, importedFamilyOf(themeId)],
      );
      return true;
    },

    async savePreferences(preferences: Preferences): Promise<boolean> {
      let zone = preferences.tasks.timeZone;
      if (zone !== null) {
        zone = storedTaskZone(await taskTimeZones(client), zone);
        if (!zone) return false;
      }
      await client.query(
        `update account_preferences set theme=$2, theme_family=$3, spell_check=$4,
            time_zone=$5, time_zone_automatic=$6, automatic_reminder_minutes=$7,
            task_all_workspaces=$8, task_show_name=$9, task_list_sorts=$10,
            start_view=$11, usage_analytics=$12, display=display || $13::jsonb,
            updated_at=now() where account_id=$1`,
        [
          accountId,
          preferences.appearance,
          preferences.themeFamily,
          preferences.spellCheck,
          zone,
          preferences.tasks.timeZoneAutomatic,
          preferences.tasks.automaticReminderMinutes,
          preferences.tasks.allWorkspaces,
          preferences.tasks.showTaskName,
          preferences.tasks.listSorts,
          preferences.startView,
          preferences.usageAnalytics,
          preferences.display,
        ],
      );
      return true;
    },
  };
}
