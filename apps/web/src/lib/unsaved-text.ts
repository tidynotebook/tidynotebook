/**
 * The text of an open note that only this page holds.
 *
 * A note that closes lifts its own reload guard, because its last write runs
 * then. The application can also wait hidden behind another page, and the note
 * keeps its text there. A write that failed leaves the only copy in memory, so
 * the page in front asks this module before the person closes or signs out.
 */
import { createFactStore, type FactStore } from './fact-store.ts';
import { createScreenWriter, type ScreenWriter } from './screen-writer.ts';

/** The writer of one note, which also hears that the note is gone. */
export type UnsavedTextWriter = ScreenWriter<boolean> & {
  /** Ends a note that left the page, also while the application is hidden. */
  readonly end: () => void;
};

export type UnsavedText = {
  /** Whether an open or a hidden note holds text that no write took. */
  readonly held: FactStore<boolean>;
  /** States whether the application waits hidden with its notes. */
  readonly hide: (hidden: boolean) => void;
  /**
   * The writer of one note. A note that hides stays open here, so the write
   * that ends later still counts.
   */
  readonly writer: () => UnsavedTextWriter;
};

export function createUnsavedText(): UnsavedText {
  const held = createFactStore<boolean>(false, Object.is);
  const holders = new Set<UnsavedTextWriter>();
  let hidden = false;
  return {
    held,
    hide: (value) => {
      hidden = value;
    },
    writer: () => {
      const screen = createScreenWriter<boolean>((unsaved) => {
        if (unsaved) holders.add(writer);
        else holders.delete(writer);
        held.set(holders.size > 0);
      }, false);
      const writer: UnsavedTextWriter = {
        ...screen,
        close: () => {
          if (!hidden) screen.close();
        },
        end: screen.close,
      };
      return writer;
    },
  };
}
