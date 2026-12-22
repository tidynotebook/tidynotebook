import { useState, useLayoutEffect } from 'react';
import { createReloadGuard } from '../../lib/screen-writer.ts';

/**
 * Blocks an unsafe reload while unsaved work sits only in memory.
 *
 * A queued save is durable on this device and survives a reload, so it
 * never blocks. Only text that has not reached local storage yet, and a
 * local write that failed, keep the browser confirmation. The answer sets
 * the guard without a render, because the first key of a burst sets it. The
 * guard goes with the screen, and an answer of the store that arrives later
 * sets nothing (record 0175). `leaving` runs before the browser asks.
 */
export function useUnsafeReloadGuard(leaving: {
  readonly current: () => void;
}): (blocked: boolean) => void {
  const [guard] = useState(() =>
    createReloadGuard(window, () => leaving.current()),
  );
  useLayoutEffect(() => {
    guard.open();
    return guard.close;
  }, [guard]);
  return guard.set;
}
