import { useCallback, useEffect, useRef } from 'react';
import type { PrintNoteInput } from './print-note.ts';

export function usePrintNote(
  source: Omit<PrintNoteInput, 'text' | 'path'> & { readonly fileId: string },
  readText: { readonly current: () => string },
  path: { readonly current: string },
  notify: (message: string) => void,
): () => void {
  const current = useRef(source);
  current.current = source;
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [source.fileId],
  );

  return useCallback(() => {
    if (pending.current !== null) return;
    const request = new AbortController();
    pending.current = request;
    const input = {
      ...current.current,
      text: readText.current(),
      path: path.current,
    };
    void import('./print-note.ts')
      .then(({ printNote }) => printNote({ ...input, signal: request.signal }))
      .catch(() => {
        if (!request.signal.aborted)
          notify('Could not print this note. Try again.');
      })
      .finally(() => {
        if (pending.current === request) pending.current = null;
      });
  }, [notify, path, readText]);
}
