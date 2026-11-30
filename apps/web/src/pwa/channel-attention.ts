import { useSyncExternalStore } from 'react';
import type { NotificationChannel } from '@notesapp/api-client';
const none: readonly NotificationChannel[] = [];
let snapshot: {
  account: string;
  channels: readonly NotificationChannel[];
} | null = null;
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setChannelAttention(
  account: string,
  channels: readonly NotificationChannel[],
) {
  const disabled = channels.filter((c) => c.disabledReason !== null);
  if (
    snapshot?.account === account &&
    disabled.length === snapshot.channels.length &&
    disabled.every(
      (c, i) =>
        c.id === snapshot?.channels[i]?.id &&
        c.revision === snapshot.channels[i]?.revision,
    )
  )
    return;
  snapshot = { account, channels: disabled };
  for (const notify of listeners) notify();
}
export function useChannelAttention(account: string | null) {
  return useSyncExternalStore(
    subscribe,
    () => (snapshot?.account === account ? snapshot.channels : none),
    () => none,
  );
}
