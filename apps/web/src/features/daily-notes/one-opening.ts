import type { CalendarDate } from '@tidynotebook/core';
import { noLaterNoteCommand } from '../../lib/note-typing.ts';
import type { DailyNoteListener } from './daily-notes-context.ts';

type Opening = CalendarDate & {
  readonly listeners: DailyNoteListener[];
  readonly ended: Promise<boolean>;
};

/** Runs one open of a daily note at a time. */
export function createOneOpening() {
  let running: Opening | null = null;
  return {
    /**
     * Joins the open that runs, or gives null when none runs. A second press
     * for the same date gets the same note, and one for another date gets none.
     */
    join: (
      { year, month, day }: CalendarDate,
      heard: DailyNoteListener,
    ): Promise<boolean> | null => {
      if (running === null) return null;
      if (
        running.year !== year ||
        running.month !== month ||
        running.day !== day
      )
        return Promise.resolve(false);
      running.listeners.push(heard);
      return running.ended;
    },
    /** Starts an open. It stops only when each listener answers false. */
    run: (
      date: CalendarDate,
      heard: DailyNoteListener,
      open: (tell: DailyNoteListener) => Promise<boolean>,
    ): Promise<boolean> => {
      const listeners = [heard];
      const ended = open((fileId, path) =>
        listeners
          .map((listener) => listener(fileId, path))
          .some((answer) => answer !== false),
      ).finally(() => {
        running = null;
      });
      running = { ...date, listeners, ended };
      return ended;
    },
  };
}

/** Stops an open when a later command opens another note. */
export function unlessLaterCommand(
  heard?: DailyNoteListener,
): DailyNoteListener {
  const isLast = noLaterNoteCommand();
  return (fileId, path) => (isLast() ? heard?.(fileId, path) : false);
}
