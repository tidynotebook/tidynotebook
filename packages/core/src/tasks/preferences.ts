export type TaskPreferences = {
  readonly timeZone: string | null;
  readonly timeZoneAutomatic: boolean;
  readonly automaticReminderMinutes: number | null;
  readonly showTaskName: boolean;
  readonly allWorkspaces: boolean;
  readonly version: number;
};

export const defaultTaskPreferences: TaskPreferences = {
  timeZone: null,
  timeZoneAutomatic: true,
  automaticReminderMinutes: 0,
  showTaskName: true,
  allWorkspaces: false,
  version: 0,
};

export type TaskPreferencesChange =
  | { readonly deviceTimeZone: string; readonly version: number }
  | {
      readonly timeZone?: string;
      readonly timeZoneAutomatic?: boolean;
      readonly automaticReminderMinutes?: number | null;
      readonly showTaskName?: boolean;
      readonly allWorkspaces?: boolean;
    };

function validZone(zone: string): boolean {
  if (/^[+-]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function changedTaskPreferences(
  current: TaskPreferences,
  change: TaskPreferencesChange,
): TaskPreferences | null {
  if ('deviceTimeZone' in change) {
    if (!current.timeZoneAutomatic || change.version !== current.version)
      return current;
    if (!validZone(change.deviceTimeZone)) return null;
    return change.deviceTimeZone === current.timeZone
      ? current
      : { ...current, timeZone: change.deviceTimeZone };
  }
  const automatic = change.timeZoneAutomatic ?? current.timeZoneAutomatic;
  if (
    change.timeZone !== undefined &&
    (automatic || !validZone(change.timeZone))
  )
    return null;
  const minutes = change.automaticReminderMinutes;
  if (
    minutes !== undefined &&
    minutes !== null &&
    ![0, 10, 30, 60].includes(minutes)
  )
    return null;
  return {
    ...current,
    timeZone: change.timeZone ?? current.timeZone ?? (automatic ? null : 'UTC'),
    timeZoneAutomatic: automatic,
    automaticReminderMinutes:
      minutes === undefined ? current.automaticReminderMinutes : minutes,
    showTaskName: change.showTaskName ?? current.showTaskName,
    allWorkspaces: change.allWorkspaces ?? current.allWorkspaces,
  };
}
