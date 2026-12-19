/**
 * The actions the open note screen offers to the rest of the shell.
 *
 * The command palette lives in the shell and the note screen lives under
 * it, so the note screen registers what it can do and the palette offers
 * only those actions. This replaces the window event bus that connected
 * the old header search to the editor: the channel is typed, it is scoped
 * to the React tree, and an action that no screen registered is not
 * offered at all.
 */
import { useMemo, useState, type ReactNode } from 'react';
import {
  type NoteScreenActions,
  type NoteActionsChannel,
  NoteActionsContext,
} from './note-actions-context.ts';

/** Holds what the open note screen registered. */
export function NoteActionsScope({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const [actions, setActions] = useState<NoteScreenActions | null>(null);
  const value = useMemo<NoteActionsChannel>(
    () => ({ actions, register: setActions }),
    [actions],
  );
  return (
    <NoteActionsContext.Provider value={value}>
      {children}
    </NoteActionsContext.Provider>
  );
}
