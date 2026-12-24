/**
 * Decides when to look for a first tag in the notes of a workspace.
 *
 * It looks one time in every note when the answer is not known, and then only
 * in the notes that change. From a change until the look at it, the kept answer
 * is `unknown`. So a page that closes in between loses nothing: the next start
 * looks in every note.
 */
import type { TagKnowledge } from './tag-knowledge.ts';

export type TagLookPorts = {
  readonly known: () => TagKnowledge;
  readonly keep: (knowledge: TagKnowledge) => void;
  /** Whether one of these notes has a tag, or one of all for `null`. */
  readonly holdsTag: (
    fileIds: readonly string[] | null,
    ended: () => boolean,
  ) => Promise<boolean>;
  /** Runs work after a wait and when the page is idle, until it is cancelled. */
  readonly later: (waitMs: number, work: () => void) => () => void;
};

/** A change waits for the changes of the same burst, such as a download. */
const burstMs = 800;

export function createTagLook(ports: TagLookPorts): {
  /** Tells of a changed note, or that every note can have changed. */
  readonly changed: (fileId: string | null) => void;
  readonly end: () => void;
} {
  const waiting = new Set<string>();
  let all = ports.known() === 'unknown';
  let cancel: (() => void) | null = null;
  let looking = false;
  let again = false;
  let ended = false;

  async function look(): Promise<void> {
    if (looking) {
      again = true;
      return;
    }
    const every = all;
    const fileIds = [...waiting];
    all = false;
    waiting.clear();
    looking = true;
    try {
      const found = await ports.holdsTag(every ? null : fileIds, () => ended);
      if (ended) return;
      if (found) ports.keep('yes');
      else if (!all && waiting.size === 0) ports.keep('no');
    } catch {
      // The answer stays `unknown`. The next change or start looks again.
      all ||= every;
      for (const fileId of fileIds) waiting.add(fileId);
    } finally {
      looking = false;
    }
    if (!again || ended) return;
    again = false;
    await look();
  }

  function plan(waitMs: number): void {
    cancel ??= ports.later(waitMs, () => {
      cancel = null;
      void look();
    });
  }

  if (all) plan(0);
  return {
    changed(fileId) {
      if (fileId === null) all = true;
      else waiting.add(fileId);
      if (ports.known() === 'no') ports.keep('unknown');
      plan(burstMs);
    },
    end() {
      ended = true;
      cancel?.();
    },
  };
}
