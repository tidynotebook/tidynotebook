/**
 * Creating a note without loading the editor implementation.
 *
 * A new note starts as an empty draft in the store, and its create waits in
 * the queue at once, so it reaches the server with no edit. The router then
 * opens the editor with the handoff state. The rules of the draft itself live
 * in `new-note-draft.ts`.
 *
 * This module holds the hook and no button. The one action of a screen sits in
 * the screen and appears once, so the note list renders its own primary button
 * and the sidebar renders a row.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { LocalStore } from '@tidynotebook/sync';
import { displayNoteName } from '../../lib/note-name.ts';
import { holdNoteTyping } from '../../lib/note-typing.ts';

type CreationScope = { readonly workspaceId: string; active: boolean };

/** Creates one empty note and opens it. */
export function useCreateNote(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
  onError?: (message: string | null) => void,
): {
  /** Creates a "New note" in the named folder, or at the root for none. */
  readonly create: (folder?: string) => void;
  readonly openOrCreate: (path: string) => void;
  readonly error: string | null;
  readonly clearError: () => void;
} {
  const navigate = useNavigate();
  const currentScope = useRef<CreationScope | null>(null);
  const creating = useRef<{ readonly scope: CreationScope } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useLayoutEffect(() => {
    const scope: CreationScope = { workspaceId, active: true };
    currentScope.current = scope;
    setError(null);
    return () => {
      scope.active = false;
      if (currentScope.current === scope) currentScope.current = null;
    };
  }, [store, accountId, workspaceId]);

  const create = useCallback(
    (folder = '', exactPath?: string): void => {
      const scope = currentScope.current;
      if (scope === null || !scope.active || scope.workspaceId !== workspaceId)
        return;
      const typing = holdNoteTyping({
        accountId,
        workspaceId,
        owner: creating,
        isNew: exactPath === undefined,
      });
      if (typing === null) return;
      const attempt = { scope };
      creating.current = attempt;
      const isCurrent = (): boolean =>
        scope.active &&
        currentScope.current === scope &&
        creating.current === attempt;
      const report = (message: string | null): void => {
        onError?.(message);
        if (isCurrent()) setError(message);
        if (message !== null) typing.failed(message);
      };
      if (store === null || accountId === null) {
        report('Local storage is unavailable, so a note cannot be made.');
        if (creating.current === attempt) creating.current = null;
        return;
      }
      void (async (): Promise<void> => {
        const madeAt = Date.now();
        try {
          const { createWorkspaceNote } =
            await import('./create-workspace-note.ts');
          const result = await createWorkspaceNote({
            store,
            accountId,
            workspaceId,
            folder,
            exactPath,
          });
          if ('error' in result) {
            report(result.error);
            return;
          }
          report(null);
          if (!isCurrent()) {
            typing.failed('The new note is not open.');
            return;
          }
          if (!typing.opens(result.fileId)) return;
          await navigate(
            `/w/${workspaceId}/notes/${result.fileId}`,
            result.created
              ? {
                  state: {
                    focusNoteText: true,
                    noteMadeAt: madeAt,
                    noteName: displayNoteName(result.path),
                  },
                }
              : undefined,
          );
        } catch {
          report('The note could not be opened on this device.');
        } finally {
          if (creating.current === attempt) creating.current = null;
        }
      })();
    },
    [store, accountId, workspaceId, navigate, onError],
  );

  const openOrCreate = useCallback(
    (path: string) => create('', path),
    [create],
  );
  const clearError = useCallback(() => setError(null), []);
  return { create, openOrCreate, error, clearError };
}
