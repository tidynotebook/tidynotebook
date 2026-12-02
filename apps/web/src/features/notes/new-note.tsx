/**
 * Creating a note without loading the editor implementation.
 *
 * A new note starts as an empty draft in the store, and its create waits in
 * the queue at once, so it reaches the server with no edit (record 0104). The
 * router then opens the editor with the handoff state. The rules of the draft
 * itself live in `new-note-draft.ts`.
 *
 * This module holds the hook and no button. The one action of a screen sits in
 * the screen and appears once (decision 0062), so the note list renders its own
 * primary button and the sidebar renders a row.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { LocalStore } from '@notesapp/sync';
import { displayNoteName } from '../../lib/note-name.ts';

type CreationScope = { readonly workspaceId: string; active: boolean };

/** Creates one empty note and opens it. */
export function useCreateNote(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
  onError?: (message: string | null) => void,
  onCreationStart?: () => (message: string | null) => boolean | void,
): {
  /**
   * Creates the note in the named folder, or at the root for an empty name.
   * A chosen name is made free in the folder; with none, "New note" is.
   */
  readonly create: (folder?: string, template?: string, name?: string) => void;
  readonly openOrCreate: (path: string) => void;
  readonly error: string | null;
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
    (
      folder = '',
      template?: string,
      name?: string,
      exactPath?: string,
    ): void => {
      const scope = currentScope.current;
      if (scope === null || !scope.active || scope.workspaceId !== workspaceId)
        return;
      if (creating.current?.scope === scope) return;
      const attempt = { scope };
      creating.current = attempt;
      const isCurrent = (): boolean =>
        scope.active &&
        currentScope.current === scope &&
        creating.current === attempt;
      // The surviving owner assigns order when work starts, so an older
      // completion cannot replace the result of a newer creator instance.
      const completed = onCreationStart?.();
      const report = (message: string | null): boolean => {
        let accepted = true;
        if (completed === undefined) onError?.(message);
        else accepted = completed(message) !== false;
        if (accepted && isCurrent()) setError(message);
        return accepted;
      };
      if (store === null || accountId === null) {
        report('Local storage is unavailable, so a note cannot be made.');
        if (creating.current === attempt) creating.current = null;
        return;
      }
      void (async (): Promise<void> => {
        try {
          const { createWorkspaceNote } =
            await import('./create-workspace-note.ts');
          const result = await createWorkspaceNote({
            store,
            accountId,
            workspaceId,
            folder,
            template,
            name,
            exactPath,
          });
          if ('error' in result) {
            report(result.error);
            return;
          }
          if (!report(null) || !isCurrent()) return;
          await navigate(
            `/w/${workspaceId}/notes/${result.fileId}`,
            result.created
              ? {
                  state: {
                    focusNoteText: true,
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
    [store, accountId, workspaceId, navigate, onError, onCreationStart],
  );

  const openOrCreate = useCallback(
    (path: string) => create('', undefined, undefined, path),
    [create],
  );
  return { create, openOrCreate, error };
}
