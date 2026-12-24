import { useCallback, useEffect, useState } from 'react';
import { generateUUID } from '@tidynotebook/core';
import {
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
  | { readonly kind: 'failed' }
  | {
      readonly kind: 'item';
      readonly item: SharedItem;
      readonly count: number;
    };

/** The item that waits, with the files that the system opened as one too. */
export function useSharedItem(): {
  readonly waiting: WaitingItem;
  readonly readAgain: () => void;
} {
  const [waiting, setWaiting] = useState<WaitingItem>({ kind: 'loading' });
  const readAgain = useCallback((): void => {
    void readSharedItems(window.caches).then(
      ({ item, count }) =>
        setWaiting(
          item === null ? { kind: 'none' } : { kind: 'item', item, count },
        ),
      () => setWaiting({ kind: 'failed' }),
    );
  }, []);
  useEffect(readAgain, [readAgain]);
  useEffect(() => {
    window.launchQueue?.setConsumer((launch) => {
      const handles = launch.files ?? [];
      if (handles.length === 0) return;
      void Promise.all(handles.map((handle) => handle.getFile()))
        .then((files) =>
          keepSharedItem(
            window.caches,
            { title: '', text: '', url: '', files },
            Date.now(),
            generateUUID(),
          ),
        )
        .then(readAgain, () => setWaiting({ kind: 'failed' }));
    });
  }, [readAgain]);
  return { waiting, readAgain };
}
