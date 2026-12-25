import { generateUUID } from '@tidynotebook/core';

/** Where session storage holds the identity of this tab. */
export const syncTabKey = 'notesapp.sync-worker';

const lockName = (tabId: string): string => `notesapp-sync-tab:${tabId}`;

/**
 * The check whether the page of one tab is open, or `undefined` in a browser
 * without locks.
 *
 * Each page holds the lock of its tab. The browser frees it when the page
 * ends, also after a crash. A page that the browser only paused keeps it.
 */
export function openTabCheck(
  locks: Pick<LockManager, 'query'> | undefined,
): ((tabId: string) => Promise<boolean>) | undefined {
  if (locks === undefined) return undefined;
  return async (tabId) => {
    const { held } = await locks.query();
    return held?.some(({ name }) => name === lockName(tabId)) ?? false;
  };
}

type Release = () => void;
type Claim = { readonly id: string; readonly release: Release | null };
type Take = (id: string) => Promise<Release | null>;

export async function claimSyncTab(
  stored: string | null,
  current: string | null,
  take: Take | null,
  create: () => string,
): Promise<Claim> {
  // Without a lock, a stored ID can belong to another tab.
  if (take === null) return { id: current ?? create(), release: null };
  let id = current ?? stored ?? create();
  for (;;) {
    const release = await take(id);
    if (release !== null) return { id, release };
    id = create();
  }
}

function takeLock(locks: LockManager, name: string): Promise<Release | null> {
  return new Promise((resolve, reject) => {
    void locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (lock === null) {
          resolve(null);
          return;
        }
        return new Promise<void>((release) => resolve(release));
      })
      .catch(reject);
  });
}

/** Keeps the tab identity claimed while the document is active. */
export function startSyncTab(
  onClaim: (id: string, current: () => Promise<string>) => void,
): void {
  const locks = navigator.locks;
  let take: Take | null =
    locks === undefined
      ? null
      : (candidate) => takeLock(locks, lockName(candidate));
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(syncTabKey) || null;
  } catch {
    // Session storage can be blocked by browser preferences.
  }
  let id: string | null = null;
  let generation = 0;
  let release: Release | null = null;
  let pending: Promise<string>;
  const current = (): Promise<string> => pending;
  const show = (previous?: Promise<string>): void => {
    const showing = ++generation;
    pending = Promise.resolve(previous).then(async () => {
      const claim = await claimSyncTab(stored, id, take, generateUUID).catch(
        () => {
          take = null;
          return claimSyncTab(null, null, take, generateUUID);
        },
      );
      if (showing !== generation) {
        claim.release?.();
        return claim.id;
      }
      id = claim.id;
      release = claim.release;
      try {
        if (release === null) sessionStorage.removeItem(syncTabKey);
        else sessionStorage.setItem(syncTabKey, id);
      } catch {
        // The current document can still use its claimed identity.
      }
      onClaim(id, current);
      return id;
    });
  };

  window.addEventListener('pagehide', () => {
    generation += 1;
    release?.();
    release = null;
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) show(pending);
  });
  show();
}
