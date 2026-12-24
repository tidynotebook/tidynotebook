import { useCallback, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import type { CalendarDate } from '@tidynotebook/core';
import { queryWith } from '../../lib/address-query.ts';
import { startActionMember } from '../../pwa/app-entries.ts';
import type { DailyNoteListener } from './daily-notes-context.ts';

/** What one open of a daily note asks for. */
export type DailyNoteOpening = {
  readonly date: CalendarDate;
  readonly replace: boolean;
  readonly heard: DailyNoteListener | undefined;
};

type PendingOpening = DailyNoteOpening & {
  readonly address: string;
  /** Hears whether the note opened. */
  readonly ended: (opened: boolean) => void;
};

/**
 * Holds one open of a daily note until what it needs has arrived. An open is
 * over when the person goes somewhere else. The address of a shortcut loses its
 * member before the open, so that change does not count.
 */
export function usePendingOpen() {
  const { pathname, search } = useLocation();
  const address = `${pathname}${queryWith(search, startActionMember, null)}`;
  const here = useRef(address);
  here.current = address;
  const pending = useRef<PendingOpening | null>(null);

  const cancel = useCallback((): void => {
    pending.current?.ended(false);
    pending.current = null;
  }, []);
  /** Gives the open that waits, which then waits no more. */
  const take = useCallback((): PendingOpening | null => {
    const held = pending.current;
    pending.current = null;
    return held;
  }, []);
  /** Holds an open. `late` ends the wait after its time. */
  const hold = useCallback(
    (
      opening: DailyNoteOpening,
      late?: { readonly after: number; readonly run: () => void },
    ): Promise<boolean> => {
      cancel();
      return new Promise((ended) => {
        const mine = { ...opening, address: here.current, ended };
        pending.current = mine;
        if (late !== undefined)
          setTimeout(() => {
            if (pending.current !== mine) return;
            cancel();
            late.run();
          }, late.after);
      });
    },
    [cancel],
  );

  useEffect(() => {
    if (pending.current?.address !== address) cancel();
  }, [address, cancel]);
  useEffect(() => cancel, [cancel]);
  return { hold, take, cancel };
}
