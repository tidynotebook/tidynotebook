import { useCallback, useEffect, useRef } from 'react';
import type { PrintNoteInput } from './print-note.ts';

export function usePrintNote(
  fileId: string,
  read: () => PrintNoteInput,
  notify: (message: string) => void,
): () => void {
  const current = useRef(read);
  current.current = read;
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [fileId],
  );

  return useCallback(() => {
    if (pending.current !== null) return;
    const request = new AbortController();
    pending.current = request;
    const input = current.current();
    void import('./print-note.ts')
      .then(({ printNote }) => printNote({ ...input, signal: request.signal }))
      .catch(() => {
        if (!request.signal.aborted)
          notify('Could not print this note. Try again.');
      })
      .finally(() => {
        if (pending.current === request) pending.current = null;
      });
  }, [notify]);
}
