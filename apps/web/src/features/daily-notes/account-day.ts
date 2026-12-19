import {
  type CalendarDate,
  parseCalendarDate,
  floatingTimeAt,
} from '@tidynotebook/core';
import { dateOfInstant } from '../../lib/daily-note.ts';
import { useSession } from '../../app/session.ts';

/**
 * The date of today in the time zone of the account, which follows this
 * device unless the person chose one, or on this device before it loads.
 */
export function today(zone?: string | null): CalendarDate {
  const date = zone
    ? parseCalendarDate(floatingTimeAt(Date.now(), zone).date)
    : null;
  return date ?? dateOfInstant(new Date());
}

/** The time zone of the account, `null` until the account loads. */
export function useAccountZone(): string | null {
  return useSession().account?.preferences.tasks?.timeZone ?? null;
}
