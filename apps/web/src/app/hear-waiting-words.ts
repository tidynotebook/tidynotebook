import type { SyncNotice } from '@tidynotebook/sync';

/** `savesWaitingWords`, whose code loads after the first screen. */
export function hearWithWords(
  ...args: Parameters<
    typeof import('./saves-waiting-words.ts').savesWaitingWords
  >
): (notice: SyncNotice) => void {
  const listener = import('./saves-waiting-words.ts').then(
    ({ savesWaitingWords }) => savesWaitingWords(...args),
    // The next start tries again.
    () => () => {},
  );
  return (notice) => void listener.then((hear) => hear(notice));
}
