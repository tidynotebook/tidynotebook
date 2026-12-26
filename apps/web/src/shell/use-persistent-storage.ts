import {
  type StorageNotice,
  type PersistenceRequest,
  readPersistenceOutcome,
  persistenceAskedKey,
  persistenceNoticeClosedKey,
  persistenceNotice,
  removesUnusedData,
} from '../pwa/persistence.ts';
import { useState, useEffect, useCallback } from 'react';
import { requestPersistentStorage } from '../pwa/lifecycle.ts';

/** Reads one local setting, or `null` where the browser refuses the read. */
function readSetting(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes one local setting. A refused write keeps the value for this tab. */
function writeSetting(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Stated above.
  }
}

function tabRemovesUnusedData(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    removesUnusedData(
      navigator.userAgent,
      window.matchMedia('(display-mode: standalone)').matches,
    )
  );
}

/**
 * Asks for durable storage after the first save, once per device, and
 * answers the notice that the refusal needs now (`pwa/persistence.ts`).
 *
 * The request needs a reason the browser can see, so it runs after a save
 * instead of at start. The outcome is stored, so the request never repeats.
 * A device that was refused asks the browser again at start whether the data
 * is kept now, because a browser can grant a site that a person uses more.
 *
 * `unsentWork` is true while this device holds work the server does not
 * have, and `sending` while that work can go to the server now.
 */
export function usePersistentStorage(input: {
  readonly afterFirstSave: boolean;
  readonly unsentWork: boolean;
  readonly sending: boolean;
}): {
  readonly notice: StorageNotice;
  readonly close: () => void;
} {
  const { afterFirstSave, unsentWork, sending } = input;
  const [outcome, setOutcome] = useState<PersistenceRequest | null>(() =>
    readPersistenceOutcome(readSetting(persistenceAskedKey)),
  );
  const [removesUnused] = useState(tabRemovesUnusedData);
  const [closed, setClosed] = useState(
    () => readSetting(persistenceNoticeClosedKey) === 'closed',
  );

  useEffect(() => {
    if (outcome !== 'denied') return;
    const storage =
      typeof navigator === 'undefined' ? undefined : navigator.storage;
    if (storage === undefined || typeof storage.persisted !== 'function')
      return;
    let cancelled = false;
    void storage
      .persisted()
      .then((kept) => {
        if (cancelled || !kept) return;
        writeSetting(persistenceAskedKey, 'granted');
        setOutcome('granted');
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [outcome]);

  useEffect(() => {
    if (!afterFirstSave || outcome !== null) return;
    let cancelled = false;
    void requestPersistentStorage().then((answer) => {
      writeSetting(persistenceAskedKey, answer);
      if (!cancelled) setOutcome(answer);
    });
    return () => {
      cancelled = true;
    };
  }, [afterFirstSave, outcome]);

  const close = useCallback((): void => {
    writeSetting(persistenceNoticeClosedKey, 'closed');
    setClosed(true);
  }, []);

  return {
    notice: persistenceNotice({
      outcome,
      closed,
      unsentWork,
      sending,
      removesUnused,
    }),
    close,
  };
}
