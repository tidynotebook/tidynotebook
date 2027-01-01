import type { FactStore } from '../../lib/fact-store.ts';
import type { TabNotices } from '../../pwa/notices.ts';

export type NoteAcceptance = Pick<FactStore<boolean>, 'get' | 'subscribe'>;

export function createLiveNoteJoin(
  accepted: NoteAcceptance,
  online: () => boolean,
  sendJoin: () => void,
) {
  let joined = false;
  let retired = false;
  const tryJoin = (): void => {
    if (!joined && !retired && accepted.get() && online()) sendJoin();
  };
  return {
    tryJoin,
    /** Joins when the first upload is accepted or the account changes. */
    watch: (onAccountChanged: TabNotices['onAccountChanged']) => {
      const stopAccepted = accepted.subscribe(tryJoin);
      const stopAccount = onAccountChanged(() => {
        // An unlock gives back the access that retired the note.
        retired = false;
        tryJoin();
      });
      return () => {
        stopAccepted();
        stopAccount();
      };
    },
    get joined() {
      return joined;
    },
    get retired() {
      return retired;
    },
    markJoined: () => {
      joined = true;
    },
    reset: () => {
      joined = false;
    },
    retire: () => {
      joined = false;
      retired = true;
    },
  };
}
