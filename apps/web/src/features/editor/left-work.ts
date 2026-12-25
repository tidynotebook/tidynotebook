/**
 * Words of another tab that no version holds.
 *
 * That tab makes the version when the typing pauses. When it closes before
 * that, its words are in this note and in the store of this device, but
 * nothing sends them. So this editor looks after a quiet time and makes the
 * version itself. When more tabs stay open they look one after the other, so
 * only the first one makes it. Words of another device carry no such mark, and
 * that device sends them.
 */
import type { NoteTimers, NoteVersions } from './note-versions.ts';
import type { NoteWork } from './note-work.ts';
import type { NoteSource, OpenNote } from './open-note.ts';

/** Longer than the other tab waits for its own version. */
const quietMs = 15_000;

/** Runs `work` when no other tab of this browser does it for the same note. */
const inTurn = async (fileId: string, work: () => Promise<void>) => {
  if (navigator.locks === undefined) await work();
  else await navigator.locks.request(`notesapp:left-work:${fileId}`, work);
};

export function trackLeftWork<Token>({
  note,
  latest,
  work,
  timers: { defer, cancel },
  changed,
  versions,
}: {
  readonly note: Pick<OpenNote, 'deleted'>;
  readonly latest: () => Pick<
    NoteSource,
    'accountId' | 'workspaceId' | 'fileId'
  > & {
    readonly store: Pick<NoteSource['store'], 'readCachedNote'>;
    readonly readOnly: boolean;
  };
  readonly work: Pick<NoteWork, 'frozen'>;
  readonly timers: Pick<NoteTimers<Token>, 'defer' | 'cancel'>;
  /** Counts a change of this editor, which its next version holds. */
  readonly changed: () => void;
  readonly versions: Pick<NoteVersions, 'checkpoint'>;
}) {
  let timer: Token | null = null;
  const isLeft = async (): Promise<boolean> => {
    const { store, accountId, workspaceId, fileId, readOnly } = latest();
    if (readOnly || note.deleted || work.frozen()) return false;
    const held = await store.readCachedNote(accountId, workspaceId, fileId);
    return held?.unversioned ?? false;
  };
  const stop = (): void => {
    if (timer !== null) cancel(timer);
    timer = null;
  };
  const look = (token: Token | null): Promise<void> =>
    inTurn(latest().fileId, async () => {
      if (timer !== token || !(await isLeft()) || timer !== token) return;
      changed();
      await versions.checkpoint();
    }).catch(() => {
      // A store that cannot answer changes nothing. The next words ask again.
    });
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
