import type { FactStore } from '../../lib/fact-store.ts';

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
    watchAcceptance: () => accepted.subscribe(tryJoin),
    get joined() {
      return joined;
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
