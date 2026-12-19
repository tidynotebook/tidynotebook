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
 * sets nothing (record 0175).
 */
export function useUnsafeReloadGuard(): (blocked: boolean) => void {
  const [guard] = useState(() => createReloadGuard(window));
  useLayoutEffect(() => {
    guard.open();
    return guard.close;
  }, [guard]);
  return guard.set;
}
