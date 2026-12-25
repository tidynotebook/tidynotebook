/**
 * What a person typed in a task and did not save: the words of a new task, of
 * a changed task and of its steps.
 *
 * Browser settings hold them, because a page that ends can still write there.
 * Each open field has its own record, so two tabs do not write over each other.
 * The words of a tab that is open now stay in that tab.
 */
import { generateUUID } from '@tidynotebook/core';
import { keptAccountId } from '../app/kept-account.ts';
import { openTabCheck, syncTabKey } from '../pwa/sync-tab.ts';
import { recordName } from './forget-task-words.ts';

const prefix = `notesapp.${recordName}:`;

export const recordKey = (
  accountId: string,
  workspaceId: string,
  slot: string,
  id = '',
): string => `notesapp.${recordName}:${accountId}:${workspaceId}:${slot}:${id}`;

function ownTab(): string | null {
  try {
    return sessionStorage.getItem(syncTabKey);
  } catch {
    return null;
  }
}

/**
 * Writes a record, or removes it with no value. Answers false when the device
 * does not take it. A sign-out in another tab keeps no words after it.
 */
export function writeRecord(
  accountId: string,
  key: string,
  value?: unknown,
): boolean {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else if (keptAccountId() !== accountId) return false;
    else
      localStorage.setItem(
        key,
        JSON.stringify({ at: Date.now(), tab: ownTab(), value }),
      );
    return true;
  } catch {
    return false;
  }
}

type TaskWordsRecord = {
  readonly at: number;
  readonly tab: string | null;
  readonly value: unknown;
};

function recordOf(key: string): TaskWordsRecord | null {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return kept !== null &&
      typeof kept === 'object' &&
      'at' in kept &&
      typeof kept.at === 'number' &&
      'tab' in kept &&
      (kept.tab === null || typeof kept.tab === 'string') &&
      'value' in kept
      ? { at: kept.at, tab: kept.tab, value: kept.value }
      : null;
  } catch {
    return null;
  }
}

function recordKeys(start: string): readonly string[] {
  try {
    return Array.from(
      { length: localStorage.length },
      (_, at) => localStorage.key(at) ?? '',
    ).filter((key) => key.startsWith(start));
  } catch {
    return [];
  }
}

/** The tabs that wrote words here and are closed now, as of the last look. */
let closedTabs: ReadonlySet<string> = new Set();

let isWatching = false;

/** Looks which tabs are closed, now and each time the person comes back. */
export async function watchClosedTabs(): Promise<void> {
  if (!isWatching) {
    isWatching = true;
    window.addEventListener('focus', () => void findClosedTabs());
    document.addEventListener('visibilitychange', () => void findClosedTabs());
  }
  await findClosedTabs();
}

/** Looks which tabs are closed, so a new field can take over their words. */
export async function findClosedTabs(): Promise<void> {
  const isOpen = openTabCheck(navigator.locks);
  const tabs = new Set(
    recordKeys(prefix).flatMap((key) => recordOf(key)?.tab ?? []),
  );
  const closed = await Promise.all(
    [...tabs].map(async (tab) =>
      (await isOpen?.(tab).catch(() => false)) ? [] : [tab],
    ),
  );
  closedTabs = new Set(closed.flat());
}

const isFree = ({ tab }: TaskWordsRecord): boolean =>
  tab === null || tab === ownTab() || closedTabs.has(tab);

/** Answers the value of a record, or `null` when it has another shape. */
type Read<Value> = (value: unknown) => Value | null;

/**
 * The kept words of one open field. `slot` names the field, such as the one of
 * a new task.
 */
export function createTaskWords<Value>(
  accountId: string,
  slot: string,
  read: Read<Value>,
  /** The record that belongs to this page already. */
  id: string = generateUUID(),
) {
  let ownId = id;
  const startOf = (workspaceId: string): string =>
    recordKey(accountId, workspaceId, slot);
  let own: string | null = null;
  let last = '';
  /** The records of earlier fields, which this one shows now. */
  let taken: readonly string[] = [];
  let hasEnded = false;

  const remove = (key: string): void => void writeRecord(accountId, key);

  function clear(): void {
    if (own !== null) remove(own);
    taken.forEach(remove);
    own = null;
    taken = [];
    last = '';
  }

  /** The words that no open tab has, the newest first. */
  const free = (workspaceIds: readonly string[]) =>
    workspaceIds
      .flatMap((workspaceId) =>
        recordKeys(startOf(workspaceId)).flatMap((key) => {
          const record = key.endsWith(ownId) ? null : recordOf(key);
          const value = record && isFree(record) ? read(record.value) : null;
          return record && value !== null
            ? [{ key, workspaceId, at: record.at, value }]
            : [];
        }),
      )
      .toSorted((left, right) => right.at - left.at);

  return {
    /** The newest words that no open tab has, in one of these workspaces. */
    find(
      workspaceIds: readonly string[],
      fits: (value: Value) => boolean = () => true,
    ): { readonly workspaceId: string; readonly value: Value } | null {
      const found = free(workspaceIds).find(({ value }) => fits(value));
      taken = found ? [found.key] : [];
      return found ?? null;
    },
    /** Takes all of them. The next write or clear removes their records. */
    takeAll(workspaceIds: readonly string[]): readonly Value[] {
      const found = free(workspaceIds);
      taken = [...taken, ...found.map(({ key }) => key)];
      return found.map(({ value }) => value);
    },
    write(workspaceId: string, value: Value): void {
      if (hasEnded) return;
      const key = startOf(workspaceId) + ownId;
      const text = JSON.stringify(value);
      if (key === own && text === last) return;
      // Without space, the words stay in the field and in the older record.
      if (!writeRecord(accountId, key, value)) return;
      if (own !== null && own !== key) remove(own);
      taken.forEach(remove);
      taken = [];
      own = key;
      last = text;
    },
    /** Leaves the words on this device. The next write makes another record. */
    release: (): void => {
      ownId = generateUUID();
      own = null;
      taken = [];
      last = '';
    },
    clear,
    /** Forgets the words for good: they are saved, or the person left them. */
    end: (): void => {
      hasEnded = true;
      clear();
    },
  };
}
