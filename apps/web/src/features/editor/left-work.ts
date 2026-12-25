/**
 * Words of another tab that no version holds.
 *
 * That tab makes the version when the typing pauses. When it closes before
 * that, its words are in this note and in the store of this device, but
 * nothing sends them. So this editor looks after a quiet time and makes the
 * version itself.
 */
import type { NoteTimers } from './note-versions.ts';
import type { NoteWork } from './note-work.ts';
import type { NoteSource, OpenNote } from './open-note.ts';

/** Longer than the other tab waits for its own version. */
const quietMs = 15_000;

export function createLeftWork<Token>({
  note,
  source,
  work,
  timers: { defer, cancel },
  changed,
}: {
  readonly note: Pick<OpenNote, 'deleted'>;
  readonly source: () => NoteSource & { readonly readOnly: boolean };
  readonly work: Pick<NoteWork, 'frozen'>;
  readonly timers: Pick<NoteTimers<Token>, 'defer' | 'cancel'>;
  /** Counts a change of this editor, which its next version holds. */
  readonly changed: () => void;
}) {
  let timer: Token | null = null;
  const isLeft = async (): Promise<boolean> => {
    const { store, accountId, workspaceId, fileId, readOnly } = source();
    if (readOnly || note.deleted || work.frozen()) return false;
    const held = await store.readCachedNote(accountId, workspaceId, fileId);
    return held?.unversioned ?? false;
  };
  const stop = (): void => {
    if (timer !== null) cancel(timer);
    timer = null;
  };
  const look = async (token: Token | null): Promise<void> => {
    // A store that cannot answer changes nothing. The next words ask again.
    const left = await isLeft().catch(() => false);
    if (left && timer === token) changed();
  };
  return {
    stop,
    /** Hears words that another editor or another device wrote. */
    heard: (): void => {
      stop();
      const token: Token = defer(() => void look(token), quietMs);
      timer = token;
    },
  };
}
