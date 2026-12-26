/**
 * The words in the name field of a page that is hidden.
 *
 * A phone can end a hidden page without a word. The words wait in the storage
 * of the tab, because another tab must not give the note a name that the
 * person still types. The same tab takes them when it opens the note again.
 */

/** The note whose name a person types. */
export type NamePlace = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
};

export type TypedNames = {
  /** Keeps the words, with the path that the note had. */
  readonly keep: (place: NamePlace, words: string, path: string) => void;
  /** Takes the words out, or `null` when the note has another path now. */
  readonly take: (place: NamePlace, path: string) => string | null;
  readonly drop: (place: NamePlace) => void;
};

const keyOf = ({ accountId, workspaceId, fileId }: NamePlace): string =>
  `notesapp.typed-name:${accountId}:${workspaceId}:${fileId}`;

/** Keeps the words in `storage`, which can refuse each call. */
export function createTypedNames(
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): TypedNames {
  const drop = (place: NamePlace): void => {
    try {
      storage().removeItem(keyOf(place));
    } catch {
      // A browser that blocks the storage kept no words.
    }
  };
  return {
    keep: (place, words, path) => {
      try {
        storage().setItem(keyOf(place), JSON.stringify([path, words]));
      } catch {
        // The field still holds the words while the page lives.
      }
    },
    take: (place, path) => {
      try {
        const stored: unknown = JSON.parse(
          storage().getItem(keyOf(place)) ?? 'null',
        );
        if (!Array.isArray(stored)) return null;
        const kept: readonly unknown[] = stored;
        const [keptPath, words] = kept;
        return keptPath === path && typeof words === 'string' ? words : null;
      } catch {
        return null;
      } finally {
        drop(place);
      }
    },
    drop,
  };
}

export const typedNames = createTypedNames(() => window.sessionStorage);
