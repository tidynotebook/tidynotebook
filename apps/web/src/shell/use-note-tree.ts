import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import type { PublicationScope } from '@tidynotebook/core';
import type { MenuAnchor } from '@tidynotebook/ui';
import { useSession } from '../app/session.ts';
import { useWorkspaceRole } from '../app/workspace.ts';
import type { DragItem } from '../lib/folder-moves.ts';
import type { TreeNode } from '../lib/note-list.ts';
import {
  dragItemOf,
  folderWaitsText,
  treeActionAllowed,
  treeTargetOf,
  waitsForList,
  type TreeAction,
  type TreeTarget,
} from '../lib/tree-actions.ts';
import { nameWaitsText } from '../lib/tree-name-writes.ts';
import { isActionable, noteRowKey } from '../lib/tree-rows.ts';
import { actionTargets } from '../lib/tree-selection.ts';
import { treeTabStop } from '../lib/tree-state.ts';
import { useFiles } from './files-context.ts';
import type { SidebarScrollAnchor } from './sidebar-scroll-anchor.ts';
import type { TreeDrag } from './tree-drag.ts';
import { treeGestures } from './tree-gestures.ts';
import { useLocalBadges } from './use-local-badges.ts';
import type { OpenFoldersControl } from './use-open-folders.ts';
import { useNameWrites } from './use-name-writes.ts';
import { useTreeActions } from './use-tree-actions.ts';
import { useTreeFocus } from './use-tree-focus.ts';
import { useTreeRename } from './use-tree-rename.ts';
import { useTreeReveal, type FolderRevealControl } from './use-tree-reveal.ts';
import { useTreeRows } from './use-tree-rows.ts';
import { useTreeState } from './use-tree-state.ts';
import { useWorkspacePresence } from './use-workspace-presence.ts';

/** What the tree asks the frame to do, and what it reads from it. */
export type NoteTreeProps = {
  readonly workspaceId: string;
  /** The folders and the notes of the tree, from `buildNoteTree`. */
  readonly nodes: readonly TreeNode[];
  /** Every folder the tree can show, which a rename must not take. */
  readonly knownFolders: readonly string[];
  readonly activeFileId: string | null;
  readonly takeSidebarAnchor?: (() => SidebarScrollAnchor | null) | undefined;
  /** The folder that a create action uses as its parent. */
  readonly selectedFolder: string;
  readonly folderReveal?: FolderRevealControl | undefined;
  readonly folders: OpenFoldersControl;
  readonly drag: TreeDrag;
  /** Makes a folder the create parent without changing the open page. */
  readonly onSelectFolder: (folder: string) => void;
  /** Runs after a row opens a screen, which closes the drawer on a phone. */
  readonly onNavigate: () => void;
  readonly onNewNoteIn: (folder: string) => void;
  readonly onNewFolderIn: (folder: string) => void;
  /** Opens the Publish dialog of the frame for one note or one folder. */
  readonly onPublish: (scope: PublicationScope) => void;
  /** Opens the dialog that sets if apps can change the notes of a folder. */
  readonly onAppAccess: (folder: string) => void;
  readonly onExportFolder: (folder: string) => void;
  /**
   * Opens the Move to folder dialog of the frame for some rows, with the way
   * the tree takes the focus back when the dialog closes.
   */
  readonly onMove: (
    items: readonly DragItem[],
    returnFocus: () => void,
  ) => void;
};

export type NoteTreeModel = ReturnType<typeof useNoteTree>;

/** What the role of a person lets them do with the rows. */
const accessOf = (role: ReturnType<typeof useWorkspaceRole>) => ({
  readOnly: role === 'viewer',
  canPublish: role === 'owner' || role === 'admin',
});

/** Why an action must wait, or `null` when it can run. */
function waitText(
  action: TreeAction,
  targets: readonly TreeTarget[],
  complete: boolean,
  names: Pick<ReturnType<typeof useNameWrites>, 'waits'>,
): string | null {
  if (waitsForList(action, targets, complete)) return folderWaitsText;
  return names.waits(action, targets) ? nameWaitsText : null;
}

/** The state of the sidebar tree, which its rows and its menu share. */
export function useNoteTree(props: NoteTreeProps) {
  const { workspaceId, drag, selectedFolder, onSelectFolder } = props;
  const { openFolders, toggleFolder, openFolder } = props.folders;
  const access = accessOf(useWorkspaceRole(workspaceId));
  const navigate = useNavigate();
  const files = useFiles();
  const accountId = useSession().account?.accountId ?? null;
  const { state, send, say } = useTreeState();
  const { selection, focusKey, menu } = state;
  const names = useNameWrites(files.notes, props.nodes);
  const { rows, order, rowByKey, indexByKey, inView, rendered } = useTreeRows(
    names.nodes,
    openFolders,
    focusKey,
  );
  const openKey =
    props.activeFileId === null ? null : noteRowKey(props.activeFileId);

  const elements = useRef(new Map<string, HTMLElement>());
  const attachList = useTreeReveal({
    accountId,
    workspaceId,
    openKey,
    indexByKey,
    elements,
    rowsInView: inView,
    folderReveal: props.folderReveal,
    takeSidebarAnchor: props.takeSidebarAnchor,
  });
  const focus = useTreeFocus({
    order,
    indexByKey,
    elements,
    reveal: inView.reveal,
    focusKey,
    keyAfter: names.keyAfter,
    place: (key) => send({ kind: 'focus', key }),
  });
  const { focusRow } = focus;
  useEffect(() => send({ kind: 'rows', order }), [order, send]);

  /** The targets of some keys, in the order of the screen. */
  const targetsOf = (keys: readonly string[]): readonly TreeTarget[] =>
    keys.flatMap((key) => {
      const row = rowByKey.get(key);
      return row === undefined ? [] : [treeTargetOf(row)];
    });
  /** The rows an action started from one row acts on. */
  const keysFor = (key: string) => actionTargets(selection, order, key);
  function openNote(fileId: string): void {
    send({ kind: 'clear' });
    props.onNavigate();
    void navigate(`/w/${workspaceId}/notes/${fileId}`);
  }

  const actions = useTreeActions({
    ...props,
    accountId,
    say,
    openNote,
    clearSelection: () => send({ kind: 'clear' }),
    returnFocus: focus.returnFocus,
  });
  const rename = useTreeRename({
    files,
    knownFolders: props.knownFolders,
    names,
    write: actions.renameFiles,
    folderMoved: (from, to) => {
      files.moveEmptyFolders(from, to);
      if (openFolders.has(from)) openFolder(to);
      if (selectedFolder === from) onSelectFolder(to);
    },
    say: (problem) =>
      say(problem === null ? null : { tone: 'problem', text: problem }),
    focusRow,
    focusWhenShown: focus.focusWhenShown,
  });
  /** Turns the name of one row into a field. */
  function startRename(key: string): void {
    const row = rowByKey.get(key);
    if (row === undefined) return;
    send({ kind: 'focus', key });
    rename.start(key, treeTargetOf(row));
  }
  /** Runs one action of the tree on some rows. */
  function run(action: TreeAction, keys: readonly string[]): void {
    if (!treeActionAllowed(action, access)) return;
    const wait = waitText(action, targetsOf(keys), files.complete, names);
    if (wait !== null) return say({ tone: 'status', text: wait });
    if (action !== 'rename') actions.run(action, targetsOf(keys));
    else if (keys[0] !== undefined) startRename(keys[0]);
  }
  const openMenu = (key: string, anchor: MenuAnchor, keyboard = false): void =>
    send({ kind: 'openMenu', key, order, anchor, keyboard });

  function selectFolder(path: string): void {
    send({ kind: 'clear' });
    onSelectFolder(path);
    toggleFolder(path);
  }

  const gestures = treeGestures({
    rows,
    order,
    state,
    send,
    openKey: openKey !== null && rowByKey.has(openKey) ? openKey : null,
    elements,
    focusRow,
    openNote,
    selectFolder,
    toggleFolder,
    openMenu,
    run,
    keysFor,
  });

  return {
    workspaceId,
    access,
    drag,
    selectedFolder,
    toggleFolder,
    openKey,
    presence: useWorkspacePresence(workspaceId),
    localBadges: useLocalBadges(files.notes),
    attachList,
    rendered,
    tabStop: treeTabStop(
      rendered.filter(isActionable).map((row) => row.key),
      focusKey,
      openKey,
    ),
    selection,
    selecting: selection.keys.size > 0,
    menu,
    message: state.message,
    rename,
    names,
    targetsOf,
    dragItems: (key: string) => targetsOf(keysFor(key)).map(dragItemOf),
    register: (key: string, element: HTMLElement | null): void => {
      if (element === null) elements.current.delete(key);
      else elements.current.set(key, element);
    },
    entered: (key: string, element: HTMLElement): void => {
      focus.entered(element);
      send({ kind: 'focus', key });
    },
    left: focus.left,
    ...gestures,
    openMenu,
    closeMenu: (restoreFocus: boolean): void => {
      send({ kind: 'closeMenu' });
      if (restoreFocus && menu !== null) focusRow(menu.returnKey);
    },
    run,
  };
}
