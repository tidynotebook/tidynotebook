import { useEffect, useState } from 'react';
import { previewTagRename } from '@tidynotebook/api-client';
import { addPreview, type PreviewSum } from '../../lib/tag-rename.ts';
import { problemOf } from './tag-rename-problem.ts';

/** The rest after the last key press, before the server reads the notes. */
const typingMs = 500;
/** The rest before the server is asked again for tags that it still reads. */
const readingMs = 2000;

export type RenamePreview = {
  readonly sum: PreviewSum | null;
  readonly failure: string;
};

const empty: RenamePreview = { sum: null, failure: '' };

const readPage = (
  workspaceId: string,
  from: string,
  to: string,
  cursor: string | null,
) =>
  previewTagRename({
    path: { workspaceId },
    query: { from, to, ...(cursor === null ? {} : { cursor }) },
  });

/** What the rename would do. It shows the first notes and then adds the rest. */
export function useRenamePreview(
  workspaceId: string,
  from: string,
  to: string | null,
  online: boolean,
): RenamePreview {
  const [preview, setPreview] = useState(empty);
  useEffect(() => setPreview(empty), [workspaceId, from, to]);
  useEffect(() => {
    if (to === null || !online) return;
    let ended = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async (): Promise<void> => {
      let sum: PreviewSum | null = null;
      let cursor: string | null = null;
      do {
        const { data, error } = await readPage(workspaceId, from, to, cursor);
        if (ended) return;
        if (data === undefined) {
          setPreview({ sum, failure: problemOf(error) });
          return;
        }
        sum = addPreview(sum, data);
        cursor = data.nextCursor;
        setPreview({ sum, failure: '' });
        if (sum.notesToRead > 0) {
          plan(readingMs);
          return;
        }
      } while (cursor !== null);
    };
    const plan = (ms: number): void => {
      timer = setTimeout(() => {
        read().catch(() => {
          if (!ended)
            setPreview({
              sum: null,
              failure: 'The preview did not load. Try again in a moment.',
            });
        });
      }, ms);
    };
    plan(typingMs);
    return () => {
      ended = true;
      clearTimeout(timer);
    };
  }, [workspaceId, from, to, online]);
  return preview;
}
