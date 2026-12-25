/** Holds and finds whether the open workspace has tags. */
import { useEffect, useSyncExternalStore } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { writeRecord } from '../app/kept-account.ts';
import { readStored } from '../app/stored-value.ts';
import { memberSettingsKey } from '../lib/member-settings.ts';
import {
  decodeTagKnowledge,
  encodeTagKnowledge,
  type TagKnowledge,
} from '../lib/tag-knowledge.ts';
import { createTagLook } from '../lib/tag-look.ts';
import { whenIdle } from '../lib/when-idle.ts';
import { staleness } from './device-search-protocol.ts';

const listeners = new Set<() => void>();

const keyOf = (accountId: string, workspaceId: string): string =>
  memberSettingsKey('has-tags', accountId, workspaceId);

const knownOf = (key: string): TagKnowledge =>
  decodeTagKnowledge(readStored(key), Date.now());

/** Keeps the answer for the sidebar of this tab and of the other tabs. */
function keep(accountId: string, key: string, knowledge: TagKnowledge): void {
  const next = encodeTagKnowledge(knowledge, Date.now());
  if (readStored(key) === next) return;
  writeRecord(accountId, key, next);
  for (const listener of [...listeners]) listener();
}

export function tellHasTags(
  accountId: string,
  workspaceId: string,
  hasTags: boolean,
): void {
  keep(accountId, keyOf(accountId, workspaceId), hasTags ? 'yes' : 'no');
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** Whether this workspace has tags, as far as this device knows. */
export function useHasTags(
  accountId: string | null,
  workspaceId: string,
): boolean {
  return useSyncExternalStore(
    subscribe,
    () =>
      accountId !== null && knownOf(keyOf(accountId, workspaceId)) === 'yes',
  );
}

function later(waitMs: number, work: () => void): () => void {
  let cancel: () => void;
  const timer = setTimeout(() => {
    cancel = whenIdle(work);
  }, waitMs);
  cancel = () => clearTimeout(timer);
  return () => cancel();
}

/**
 * Looks for a first tag in the open workspace. The frame runs this on every
 * page and from its start, because a tag can come from any page and from the
 * first download. Only the code that reads a note loads later.
 */
export function useTagLook(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
): void {
  const has = useHasTags(accountId, workspaceId);
  useEffect(() => {
    if (store === null || accountId === null || has) return;
    const key = keyOf(accountId, workspaceId);
    const look = createTagLook({
      known: () => knownOf(key),
      keep: (knowledge) => keep(accountId, key, knowledge),
      holdsTag: async (fileIds, ended) => {
        const { holdsTag } = await import('./find-tags.ts');
        const files = await store.listSearchFiles(
          accountId,
          workspaceId,
          false,
          fileIds ?? undefined,
        );
        return holdsTag(files, ended);
      },
      later,
    });
    const unsubscribe = store.subscribe((change) => {
      if (
        change.accountId !== accountId ||
        (change.workspaceId !== workspaceId && change.kind !== 'reset')
      )
        return;
      const made = staleness(change);
      if (made !== 'none') look.changed(made === 'all' ? null : change.fileId);
    });
    return () => {
      unsubscribe();
      look.end();
    };
  }, [store, accountId, workspaceId, has]);
}
