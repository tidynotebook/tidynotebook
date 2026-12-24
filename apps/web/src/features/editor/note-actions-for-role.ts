import type { NoteScreenActions } from './note-actions-context.ts';
import { useMemo } from 'react';

export function useNoteActionsForRole(
  actions: NoteScreenActions,
  readOnly: boolean,
): NoteScreenActions {
  return useMemo(
    () =>
      readOnly
        ? {
            ...actions,
            deleteAndLeave: null,
            moveToFolder: null,
            duplicate: null,
            makeTask: null,
            attachImage: null,
            publish: null,
            format: null,
            formatRows: () => [],
            insertTemplate: null,
          }
        : actions,
    [actions, readOnly],
  );
}
