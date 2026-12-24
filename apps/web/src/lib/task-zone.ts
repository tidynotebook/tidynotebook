import type { Preferences } from '@tidynotebook/api-client';

/**
 * The time zone of the tasks of an account.
 *
 * An account has no zone until its first device sends one, and that is the
 * zone of the device.
 */
export function taskZone(tasks: Preferences['tasks']): string {
  return (
    tasks?.timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone
  );
}
