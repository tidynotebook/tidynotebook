/**
 * The clock of a form that reads dates from words.
 *
 * A form can stay open for days, also while the computer sleeps. The words
 * "tomorrow" and "every day" then mean the day of now, and the form shows and
 * saves that day. "In 2 hours" counts from the moment when it was typed.
 */
import { useState } from 'react';
import { floatingTimeAt, type TaskPart } from '@tidynotebook/core';
import { localDateOrder } from './parser.ts';
import { useNow } from '../../shell/now.ts';

/** The moment from which the words count, after the clock came to `now`. */
function wordsMoment(
  readAt: number,
  now: number,
  zone: string,
  parts: readonly TaskPart[],
): number {
  return parts.some(({ kind }) => kind === 'relativeTime') ||
    floatingTimeAt(readAt, zone).date === floatingTimeAt(now, zone).date
    ? readAt
    : now;
}

export function useWordsClock() {
  const clock = useNow();
  const [readAt, setReadAt] = useState(Date.now);
  // Words that the person typed after the last step of the clock are newer.
  const now = Math.max(clock, readAt);
  return {
    now,
    /** The moment from which the words count. */
    readAt,
    /** How the parser reads the words. */
    reading: (timeZone: string) => ({
      instant: readAt,
      timeZone,
      dateOrder: localDateOrder(readAt),
    }),
    /** Takes the words that the person typed. */
    typing: (change: (words: string) => void) => (words: string) => {
      setReadAt(Date.now());
      change(words);
    },
    /** Reads the words again on a new day. */
    follow: (
      zone: string,
      parsed: { readonly parts: readonly TaskPart[] } | undefined,
    ) => {
      const moment = wordsMoment(readAt, now, zone, parsed?.parts ?? []);
      if (moment !== readAt) setReadAt(moment);
    },
  };
}
