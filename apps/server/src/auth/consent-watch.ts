/**
 * The versions of the current legal documents in memory (record 0120).
 *
 * An open live room checks this key on each message, so a person who was
 * admitted under older documents stops at once. Another process can change
 * the documents, so the watch reads them again on a short interval.
 */
import type { LegalDocuments } from '@notesapp/core';

export type ConsentWatch = {
  /** The versions of the documents that apply now. */
  readonly key: () => string;
  /** Reads the documents again now. */
  readonly refresh: () => Promise<void>;
  /** Calls the listener after each change of the versions. */
  readonly onChange: (listener: () => void) => void;
  readonly close: () => void;
};

export function consentKey(documents: LegalDocuments | null): string {
  return documents === null
    ? ''
    : JSON.stringify([documents.terms.version, documents.privacy.version]);
}

/** Reads the documents once, then again on each interval. */
export async function openConsentWatch(input: {
  readonly documents: () => Promise<LegalDocuments | null>;
  readonly intervalMs: number;
}): Promise<ConsentWatch> {
  let current = consentKey(await input.documents());
  const listeners: (() => void)[] = [];
  let running: Promise<void> | null = null;
  let again = false;

  async function read(): Promise<void> {
    do {
      again = false;
      try {
        const next = consentKey(await input.documents());
        if (next !== current) {
          current = next;
          for (const listener of listeners) listener();
        }
      } catch {
        // The last key stays until a read succeeds.
      }
    } while (again);
  }

  const refresh = (): Promise<void> => {
    if (running !== null) {
      // A read that started before the change can miss it.
      again = true;
      return running;
    }
    running = read().finally(() => {
      running = null;
    });
    return running;
  };

  const timer = setInterval(() => void refresh(), input.intervalMs);
  timer.unref();
  return {
    key: () => current,
    refresh,
    onChange: (listener) => {
      listeners.push(listener);
    },
    close: () => {
      clearInterval(timer);
    },
  };
}
