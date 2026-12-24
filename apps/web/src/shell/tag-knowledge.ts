/** Holds and finds whether the open workspace has tags. */
import { useEffect, useSyncExternalStore } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { readStored, writeStored } from '../app/stored-value.ts';
import { memberSettingsKey } from '../lib/member-settings.ts';
import {
  decodeTagKnowledge,
  encodeTagKnowledge,
} from '../lib/tag-knowledge.ts';
import { whenIdle } from '../lib/when-idle.ts';
import { staleness } from './device-search-protocol.ts';

const listeners = new Set<() => void>();

const keyOf = (accountId: string, workspaceId: string): string =>
  memberSettingsKey('has-tags', accountId, workspaceId);

/** Keeps the answer for the sidebar of this tab and of the other tabs. */
export function tellHasTags(
  accountId: string,
  workspaceId: string,
  hasTags: boolean,
): void {
  const key = keyOf(accountId, workspaceId);
  const next = encodeTagKnowledge(hasTags, Date.now());
  if (readStored(key) === next) return;
  writeStored(key, next);
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** A change waits for the changes of the same burst, such as a download. */
const changeLookMs = 800;

/**
 * Looks for a first tag until the device finds one: one time in every note,
 * and then only in the notes that change.
 */
function lookForTags(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
): () => void {
  const changed = new Set<string>();
  const key = keyOf(accountId, workspaceId);
  let all = decodeTagKnowledge(readStored(key), Date.now()) === 'unknown';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ended = false;
  const look = async (): Promise<void> => {
    const every = all;
    const fileIds = [...changed];
    if (!every && fileIds.length === 0) return;
    all = false;
    changed.clear();
    try {
      const { holdsTag } = await import('./find-tags.ts');
      const files = await store.listSearchFiles(
        accountId,
        workspaceId,
        false,
        every ? undefined : fileIds,
      );
      const found = await holdsTag(files, () => ended);
      if (!ended && (found || every))
        tellHasTags(accountId, workspaceId, found);
    } catch {
      all ||= every;
      for (const fileId of fileIds) changed.add(fileId);
    }
  };
  const plan = (): void => {
    timer ??= setTimeout(() => {
      timer = null;
      void look();
    }, changeLookMs);
  };
  const cancelFirstLook = all ? whenIdle(() => void look()) : null;
  const unsubscribe = store.subscribe((change) => {
    if (
      change.accountId !== accountId ||
      (change.workspaceId !== workspaceId && change.kind !== 'reset')
    )
      return;
    const made = staleness(change);
    if (made === 'none') return;
    if (made === 'all') all = true;
    else if (change.fileId !== null) changed.add(change.fileId);
    plan();
  });
  return () => {
    ended = true;
    cancelFirstLook?.();
    unsubscribe();
    if (timer !== null) clearTimeout(timer);
  };
}

/** Whether this workspace has tags, as far as this device knows. */
export function useHasTags(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
): boolean {
  const has = useSyncExternalStore(
    subscribe,
    () =>
      accountId !== null && readStored(keyOf(accountId, workspaceId)) === 'yes',
  );
  useEffect(() => {
    if (store === null || accountId === null || has) return;
    return lookForTags(store, accountId, workspaceId);
  }, [store, accountId, workspaceId, has]);
  return has;
}
