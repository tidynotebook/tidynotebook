import { useEffect, useMemo, useRef, useState } from 'react';
import {
  checkEnded,
  checkNoticeDelayMs,
  checkStaleAfterMs,
  currentFreshness,
  freshnessOf,
  isSameCopy,
  keepsProof,
  type CopyProof,
  type Freshness,
  type OpenCopy,
} from '../lib/freshness.ts';
import type { SyncState } from '../lib/sync-state.ts';

/** The check of the copy on the screen against the server. */
export type CopyCheck = {
  /** Starts the check of a copy that opens. `read` answers its proof time. */
  readonly open: (copy: OpenCopy, read: () => Promise<string | null>) => void;
  /** Ends the work on the open copy, which the device last served then. */
  readonly close: (servedAt: number) => void;
  /** Checks the open copy again. */
  readonly restart: () => void;
  /** Reads the proof time of the open copy. */
  readonly read: () => void;
  /** No copy is open. */
  readonly clear: () => void;
};

/** Follows the check of the open copy, and states its freshness. */
export function useCopyCheck(
  online: boolean,
  state: SyncState,
): { readonly check: CopyCheck; readonly freshness: Freshness } {
  const [checkingSince, setCheckingSince] = useState<number | null>(null);
  const [checkShown, setCheckShown] = useState(false);
  const [checkTimedOut, setCheckTimedOut] = useState(false);
  const [currentAt, setCurrentAt] = useState<string | null>(null);
  const opened = useRef<OpenCopy | null>(null);
  const proven = useRef(false);
  const proof = useRef<CopyProof | null>(null);
  const readProof = useRef<() => void>(() => {});

  const check = useMemo<CopyCheck>(() => {
    const restart = (): void => {
      proven.current = false;
      setCheckingSince(Date.now());
    };
    const read = (): void => readProof.current();
    const forget = (): void => {
      opened.current = null;
      readProof.current = () => {};
    };
    return {
      open: (copy, readCurrentAt) => {
        const isOpen =
          opened.current !== null && isSameCopy(opened.current, copy);
        opened.current = copy;
        // A cold open and a new workspace show the local copy at once, and
        // they check it against the server before it counts as current. A copy
        // that is open already keeps its check and its deadline.
        if (!isOpen && !keepsProof(proof.current, copy, Date.now())) {
          restart();
          setCurrentAt(null);
        }
        readProof.current = () => {
          void readCurrentAt()
            .then((at) => {
              if (opened.current === copy) setCurrentAt(at);
            })
            .catch(() => {
              // The check stays open, and the engine reports a storage failure.
            });
        };
        read();
      },
      close: (servedAt) => {
        proof.current =
          opened.current !== null && proven.current
            ? { copy: opened.current, servedAt }
            : null;
        forget();
      },
      restart,
      read,
      clear: () => {
        forget();
        proof.current = null;
        proven.current = false;
        setCheckingSince(null);
        setCurrentAt(null);
      },
    };
  }, []);

  // Another tab can hold the lease and read the feed for this one, so the
  // proof comes from the store and not only from the engine of this tab.
  useEffect(() => {
    if (checkingSince === null) {
      setCheckShown(false);
      setCheckTimedOut(false);
      return;
    }
    if (checkEnded(checkingSince, currentAt)) {
      proven.current = true;
      setCheckingSince(null);
      return;
    }
    const since = Date.now() - checkingSince;
    const shown = setTimeout(
      () => setCheckShown(true),
      Math.max(0, checkNoticeDelayMs - since),
    );
    const timedOut = setTimeout(
      () => setCheckTimedOut(true),
      Math.max(0, checkStaleAfterMs - since),
    );
    const poll = setInterval(check.read, 1000);
    return () => {
      clearTimeout(shown);
      clearTimeout(timedOut);
      clearInterval(poll);
    };
  }, [check, checkingSince, currentAt]);

  // A new check starts its own deadline.
  useEffect(() => {
    setCheckTimedOut(false);
  }, [checkingSince]);

  const latest = checkShown
    ? freshnessOf({
        checkingSince,
        currentAt,
        online,
        state,
        timedOut: checkTimedOut,
      })
    : currentFreshness;
  const { kind } = latest;
  const syncing = kind === 'stale' && latest.syncing;
  const freshness = useMemo<Freshness>(
    () =>
      kind === 'stale'
        ? { kind, currentAt, syncing }
        : kind === 'checking' && checkingSince !== null
          ? { kind, since: checkingSince }
          : currentFreshness,
    [kind, checkingSince, currentAt, syncing],
  );
  return { check, freshness };
}
