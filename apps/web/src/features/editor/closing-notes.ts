/**
 * The editors that closed and whose last writes still run.
 *
 * A closed editor can have one more version to write, for example while it
 * repairs a failed write. Its draft can then name words that the stored
 * document gets a moment later. An open in that moment takes the words from
 * the draft as new work, and the closed editor writes them again, so the note
 * holds them two times. The next open of the note on this page waits here.
 */
import type { NoteLoadIdentity } from '../../lib/note-load-state.ts';
import { concernsNote, noteLeft, type NoteSource } from './open-note.ts';

/** One editor that closed. */
export type ClosingNote = {
  /** Settles after its last write. */
  readonly ended: Promise<unknown>;
  /** Hands its words to the store in one draft and stops every later write. */
  readonly giveUp: () => void;
};

/** How long a closed editor hears that its note left, after its last write. */
const removalNoticeMs = 1000;

/** How long an open waits for the writes of a closed editor. */
export const closingLimitMs = 2000;

const closing = new WeakMap<object, Map<string, Set<ClosingNote>>>();

function keyOf({ accountId, workspaceId, fileId }: NoteLoadIdentity): string {
  return JSON.stringify([accountId, workspaceId, fileId]);
}

/** Adds an editor that closed. The answer removes it. */
function noteCloses(
  store: object,
  identity: NoteLoadIdentity,
  note: ClosingNote,
): () => void {
  const key = keyOf(identity);
  const notes = closing.get(store) ?? new Map<string, Set<ClosingNote>>();
  closing.set(store, notes);
  const editors = notes.get(key) ?? new Set<ClosingNote>();
  notes.set(key, editors);
  editors.add(note);
  const remove = (): void => {
    editors.delete(note);
    if (editors.size === 0 && notes.get(key) === editors) notes.delete(key);
  };
  void note.ended.then(remove, remove);
  return remove;
}

/**
 * Waits until no closed editor of the note writes. An editor that is not done
 * at the limit gives up, so it can add nothing after the read that follows.
 */
export async function closedNotesEnd(
  store: object,
  identity: NoteLoadIdentity,
  wait: (ms: number) => Promise<unknown> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<void> {
  const editors = closing.get(store)?.get(keyOf(identity));
  if (editors === undefined) return;
  const ends = [...editors].map((note) => note.ended);
  await Promise.race([Promise.allSettled(ends), wait(closingLimitMs)]);
  for (const note of [...editors]) note.giveUp();
}

/**
 * Lets the last writes of an editor that closed end. When the note leaves this
 * device first, no write starts after that, and one that the store had already
 * taken is undone. The answer ends this for an editor that opens again.
 */
export function endClosedNote(
  { store, accountId, workspaceId, fileId, workingCopyId }: NoteSource,
  note: ClosingNote & { readonly freeze: () => void },
): () => void {
  const identity = { accountId, workspaceId, fileId };
  const stopHearing = store.subscribe((change) => {
    if (!concernsNote(change, identity) || !noteLeft(change)) return;
    stopHearing();
    note.freeze();
    void note.ended
      .then(() =>
        // A viewer keeps what the server accepted, so only the draft goes.
        change.accessReset === 'viewer'
          ? store.dropDraft(accountId, workspaceId, workingCopyId)
          : store.forgetPurgedFiles(accountId, workspaceId, [fileId]),
      )
      .catch(() => {
        // A store that closed or failed takes no removal.
      });
  });
  const remove = noteCloses(store, identity, note);
  // The store states a removal some time after the write that follows it.
  void note.ended.then(() => setTimeout(stopHearing, removalNoticeMs));
  return () => {
    stopHearing();
    remove();
  };
}
