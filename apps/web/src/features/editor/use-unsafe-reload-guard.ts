import {
  useContext,
  useInsertionEffect,
  useLayoutEffect,
  useState,
} from 'react';
import { UnsavedTextContext } from '../../app/unsaved-text-context.ts';
import { createReloadGuard } from '../../lib/screen-writer.ts';

/**
 * Blocks an unsafe reload while unsaved work sits only in memory.
 *
 * A queued save is durable on this device and survives a reload, so it
 * never blocks. Only text that has not reached local storage yet, and a
 * local write that failed, keep the browser confirmation. The answer sets
 * the guard without a render, because the first key of a burst sets it. The
 * guard goes with the screen, and an answer of the store that arrives later
 * sets nothing. `leaving` runs before the browser asks. The page in front of a
 * hidden application hears the same state through `lib/unsaved-text.ts`.
 */
export function useUnsafeReloadGuard(leaving: {
  readonly current: () => void;
}): (blocked: boolean) => void {
  const unsaved = useContext(UnsavedTextContext);
  const [writers] = useState(() => {
    const guard = createReloadGuard(window, () => leaving.current());
    const text = unsaved.writer();
    return {
      open: () => {
        guard.open();
        text.open();
      },
      close: () => {
        guard.close();
        text.close();
      },
      set: (blocked: boolean) => {
        guard.set(blocked);
        text.write(blocked);
      },
      end: text.end,
    };
  });
  useLayoutEffect(() => {
    writers.open();
    return writers.close;
  }, [writers]);
  // A hidden application ends its layout effects, so only this clean up tells
  // that the note itself is gone. React takes no update inside it.
  useInsertionEffect(
    () => () => {
      queueMicrotask(writers.end);
    },
    [writers],
  );
  return writers.set;
}
