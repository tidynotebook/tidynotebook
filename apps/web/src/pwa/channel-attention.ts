import { useSyncExternalStore } from 'react';
import type { NotificationChannel } from '@tidynotebook/api-client';
const none: readonly NotificationChannel[] = [];
let snapshot: {
  account: string;
  channels: readonly NotificationChannel[];
  reachable: boolean;
} | null = null;
/** Reads start in order. A result applies only if no later read applied. */
let issued = 0,
  applied = 0,
  session = 0;
const listeners = new Set<() => void>();
function notifyAll() {
  for (const notify of listeners) notify();
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** A reminder reaches the account through a channel that is on and works. */
export function remindersCanReach(
  channels: readonly Pick<NotificationChannel, 'enabled' | 'disabledReason'>[],
): boolean {
  return channels.some((c) => c.enabled && c.disabledReason === null);
}

/** The session of the channel results, which ends when they are cleared. */
export function channelSession(): number {
  return session;
}

/** Starts a read of the channel list and returns its place in the order. */
export function startChannelRead(): number {
  return ++issued;
}

/**
 * Forgets the channels when the session ends or changes, and drops the
 * results of the reads that are still in progress.
 */
export function clearChannelAttention(): void {
  session += 1;
  applied = startChannelRead();
  if (snapshot === null) return;
  snapshot = null;
  notifyAll();
}

export function setChannelAttention(
  account: string,
  channels: readonly NotificationChannel[],
  read = startChannelRead(),
  from = session,
) {
  if (from !== session || read <= applied) return;
  applied = read;
  const disabled = channels.filter((c) => c.disabledReason !== null);
  const reachable = remindersCanReach(channels);
  if (
    snapshot?.account === account &&
    snapshot.reachable === reachable &&
    disabled.length === snapshot.channels.length &&
    disabled.every(
      (c, i) =>
        c.id === snapshot?.channels[i]?.id &&
        c.revision === snapshot.channels[i]?.revision,
    )
  )
    return;
  snapshot = { account, channels: disabled, reachable };
  notifyAll();
}

export function channelReach(account: string | null): boolean | null {
  return snapshot?.account === account ? snapshot.reachable : null;
}
export function useChannelAttention(account: string | null) {
  return useSyncExternalStore(
    subscribe,
    () => (snapshot?.account === account ? snapshot.channels : none),
    () => none,
  );
}

/**
 * Whether a reminder can reach the account: `null` until the channels load,
 * then whether one channel is on and works.
 */
export function useReminderReach(account: string | null): boolean | null {
  return useSyncExternalStore(
    subscribe,
    () => channelReach(account),
    () => null,
  );
}
