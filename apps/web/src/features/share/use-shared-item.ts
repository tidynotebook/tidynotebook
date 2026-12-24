import { useCallback, useEffect, useState } from 'react';
import { generateUUID } from '@tidynotebook/core';
import {
  arrivalFailure,
  keepSharedItem,
  readSharedItems,
  type SharedItem,
} from '../../pwa/shared-items.ts';

/** The files that the system opened with the installed application. */
type LaunchParams = {
  readonly files?: readonly { readonly getFile: () => Promise<File> }[];
};
type LaunchQueue = {
  readonly setConsumer: (consumer: (launch: LaunchParams) => void) => void;
};

declare global {
  interface Window {
    readonly launchQueue?: LaunchQueue;
  }
}

export type WaitingItem =
  | { readonly kind: 'loading' }
  | { readonly kind: 'none' }
  | {
      readonly kind: 'item';
      readonly item: SharedItem;
      readonly count: number;
    };

/**
 * The item that waits for this account, with the files that the system opened
 * as one too. The item `wanted` comes first. `failure` is the reason that an
 * item was not kept or read.
 */
export function useSharedItem(
  accountId: string | null,
  wanted: string | null,
): {
  readonly waiting: WaitingItem;
  readonly failure: string | null;
  readonly readAgain: () => void;
} {
  const [waiting, setWaiting] = useState<WaitingItem>({ kind: 'loading' });
  const [failure, setFailure] = useState<string | null>(null);
  const read = useCallback(async (): Promise<void> => {
    if (accountId === null) return;
    try {
      const { item, count } = await readSharedItems(
        window.caches,
        accountId,
        wanted,
      );
      setWaiting(
        item === null ? { kind: 'none' } : { kind: 'item', item, count },
      );
    } catch {
      setWaiting({ kind: 'none' });
      setFailure('read');
    }
  }, [accountId, wanted]);
  useEffect(() => void read(), [read]);
  useEffect(() => {
    if (accountId === null) return;
    window.launchQueue?.setConsumer((launch) => {
      const handles = launch.files ?? [];
      if (handles.length === 0) return;
      setFailure(null);
      void Promise.all(handles.map((handle) => handle.getFile()))
        .then((files) =>
          keepSharedItem(
            window.caches,
            { title: '', text: '', url: '', files },
            accountId,
            Date.now(),
            generateUUID(),
          ),
        )
        .catch((error: unknown) => setFailure(arrivalFailure(error)))
        .then(read);
    });
  }, [accountId, read]);
  const readAgain = useCallback((): void => {
    setFailure(null);
    void read();
  }, [read]);
  return { waiting, failure, readAgain };
}
