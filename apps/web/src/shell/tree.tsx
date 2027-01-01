import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Stack } from '@tidynotebook/ui';
import { treeItemsClassName, treeMessageClassName } from '../lib/tree-row.ts';
import type { TreeMessage } from '../lib/tree-state.ts';
import { SidebarMessage } from './sidebar-message.tsx';
import { TreeMenu } from './tree-menu.tsx';
import { TreeRow } from './tree-row.tsx';
import { useNoteTree, type NoteTreeProps } from './use-note-tree.ts';

/** What the tree says below its rows. It lies over the end of a long list. */
function MessageLine({ message }: { readonly message: TreeMessage }) {
  const line = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const field = line.current?.parentElement?.querySelector<HTMLElement>(
      '[role="tree"] input',
    );
    if (!line.current || !field) return;
    // The list keeps some space below this line.
    field.style.scrollMarginBottom = `calc(${String(line.current.offsetHeight)}px + 1rem)`;
    field.scrollIntoView({ block: 'nearest' });
  }, [message]);
  return (
    <div ref={line} className={treeMessageClassName}>
      <SidebarMessage live tone={message.tone}>
        {message.text}
      </SidebarMessage>
    </div>
  );
}

/**
 * The tree of the sidebar: one list of rows with a selection.
 *
 * `lib/tree-rows.ts` turns the folders and the notes into the rows a person
 * can see, and `tree-row.tsx` renders them as the tree of WAI-ARIA: one `tree`
 * with a `treeitem` for each row that states its level, its place, whether it
 * is open and whether it is selected. One row is in the tab order, and the
 * keys of `lib/tree-keys.ts` move the focus, open and close a folder, build a
 * selection, rename a row in place, open the menu and move the selection to
 * Trash. A long tree renders a window of its rows.
 *
 * The action button of a row, a right click, Shift + F10 and the Menu key
 * open one menu, whose rows `lib/tree-actions.ts` decides. Each action is an
 * operation that exists: a move and a rename are one `moveFiles` of the local
 * store and a move to Trash is one `trashFiles`. The dialogs of a move and of a
 * publish sit in the frame, because the sidebar is a box that slides and a
 * dialog inside it would take its width, so this module asks the frame to open
 * them.
 *
 * A row is a drag source and a folder row is a drop target. A row of a
 * selection drags the whole selection. The rules of a drop live in
 * `lib/folder-moves.ts` and the state of the gesture in `tree-drag.ts`.
 */
export function NoteTree(props: NoteTreeProps): ReactNode {
  const tree = useNoteTree(props);
  const { message } = tree;
  return (
    <>
      <Stack
        gap={0.5}
        pad={0}
        ref={tree.attachList}
        className={treeItemsClassName}
        role="tree"
        aria-label="Notes and folders"
        aria-multiselectable="true"
      >
        {tree.rendered.map((row) => (
          <TreeRow key={row.key} tree={tree} row={row} />
        ))}
      </Stack>
      {message === null ? null : <MessageLine message={message} />}
      <TreeMenu tree={tree} />
    </>
  );
}
