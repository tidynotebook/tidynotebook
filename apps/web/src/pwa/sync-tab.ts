import { generateUUID } from '@notesapp/core';

export const syncTabKey = 'notesapp.sync-worker';

type Release = () => void;
type Claim = { readonly id: string; readonly release: Release };
type Take = (id: string) => Promise<Release | null>;

export async function claimSyncTab(
  id: string,
  take: Take,
  create: () => string,
): Promise<Claim> {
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

async function takeChannel(name: string): Promise<Release | null> {
  const channel = new BroadcastChannel(name);
  let taken = false;
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (data === 'probe') channel.postMessage('taken');
    if (data === 'taken') taken = true;
  };
  channel.postMessage('probe');
  await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
  if (!taken) return () => channel.close();
  channel.close();
  return null;
}

/** Keeps the tab identity claimed while the document is active. */
export function startSyncTab(
  onClaim: (id: string, current: () => Promise<string>) => void,
): void {
  const locks = navigator.locks;
  const hasChannel = typeof BroadcastChannel !== 'undefined';
  let id = generateUUID();
  try {
    const stored = sessionStorage.getItem(syncTabKey);
    if ((locks !== undefined || hasChannel) && stored) id = stored;
  } catch {
    // Session storage can be blocked by browser preferences.
  }
  const take: Take = async (candidate) => {
    const name = `notesapp-sync-tab:${candidate}`;
    if (locks !== undefined) {
      try {
        return await takeLock(locks, name);
      } catch {
        // A page without permission to use Web Locks can probe other tabs.
      }
    }
    return hasChannel ? takeChannel(name) : () => {};
  };

  let generation = 0;
  let release: Release | undefined;
  let pending = Promise.resolve(id);
  const current = (): Promise<string> => pending;
  const show = (): void => {
    const showing = ++generation;
    pending = pending.then(async () => {
      const claim = await claimSyncTab(id, take, generateUUID);
      if (showing !== generation) {
        claim.release();
        return id;
      }
      id = claim.id;
      release = claim.release;
      try {
        sessionStorage.setItem(syncTabKey, id);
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
    release = undefined;
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) show();
  });
  show();
}
