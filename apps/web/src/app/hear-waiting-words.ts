import type { SyncNotice } from '@tidynotebook/sync';

type Hear = (notice: SyncNotice) => void;

/**
 * Hears notices with code that `load` brings. A load can fail while the
 * connection is bad, and then the next notice loads again. A notice of
 * returned work comes only one time, so it waits for the code.
 */
export function hearWhenLoaded(load: () => Promise<Hear>): Hear {
  let loading: Promise<Hear | null> | null = null;
  let returned: SyncNotice | null = null;
  const loaded = () =>
    (loading ??= load().catch(() => {
      loading = null;
      return null;
    }));
  void loaded();
  return (notice) => {
    void loaded().then((hear) => {
      if (hear === null) {
        if (notice.kind === 'work-returns') returned = notice;
        return;
      }
      if (returned !== null) hear(returned);
      returned = null;
      hear(notice);
    });
  };
}

/** `savesWaitingWords`, whose code loads after the first screen. */
export const hearWithWords = (
  ...args: Parameters<
    typeof import('./saves-waiting-words.ts').savesWaitingWords
  >
): Hear =>
  hearWhenLoaded(async () => {
    const { savesWaitingWords } = await import('./saves-waiting-words.ts');
    return savesWaitingWords(...args);
  });
