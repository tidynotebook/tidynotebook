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

export type UnsavedText = {
  /** Whether an open or a hidden note holds text that no write took. */
  readonly held: FactStore<boolean>;
  /** States whether the application waits hidden with its notes. */
  readonly hide: (hidden: boolean) => void;
  /**
   * The writer of one note. A note that hides stays open here, so the write
   * that ends later still counts.
   */
  readonly writer: () => ScreenWriter<boolean>;
};

export function createUnsavedText(): UnsavedText {
  const held = createFactStore<boolean>(false, Object.is);
  let hidden = false;
  return {
    held,
    hide: (value) => {
      hidden = value;
    },
    writer: () => {
      const screen = createScreenWriter<boolean>(held.set, false);
      return {
        ...screen,
        close: () => {
          if (!hidden) screen.close();
        },
      };
    },
  };
}
