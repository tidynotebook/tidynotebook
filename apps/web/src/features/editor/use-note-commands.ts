import {
  useCallback,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { useNavigate } from 'react-router';
import {
  runFormatAction,
  type EditorView,
  type FormatActionId,
  type FormatContext,
  foldActionsOf,
  runFoldAction,
} from '@tidynotebook/editor';
import type { LocalStore } from '@tidynotebook/sync';
import { formatPaletteRows } from '../../lib/format-toolbar.ts';
import { baseNameOf, displayNoteName, folderOf } from '../../lib/note-name.ts';
import type { FilesValue } from '../../shell/files-context.ts';
import { downloadNote, transferFailureMessage } from '../export/export.ts';
import { useNoteCopies } from '../share-note/use-note-copies.tsx';
import { duplicateNote } from '../notes/duplicate-note.ts';
import { useDeleteNotice } from '../trash/delete-notice-context.ts';
import { useCopyNote } from './copy-note.tsx';
import { useInsertTemplate } from './insert-template.ts';
import {
  useRegisterNoteActions,
  type NoteScreenActions,
} from './note-actions-context.ts';
import { useNoteActionsForRole } from './note-actions-for-role.ts';
import type { NoteSession } from './note-session.ts';
import { useBlockActions } from './use-block-actions.tsx';
import { useMakeTask } from './use-make-task.tsx';
import { useHeadingLinks } from './use-heading-links.tsx';

export type NoteCommandsInput = {
  readonly source: {
    readonly store: LocalStore;
    readonly accountId: string;
    readonly workspaceId: string;
    readonly fileId: string;
  };
  readonly session: NoteSession;
  readonly viewRef: RefObject<EditorView | null>;
  readonly filesRef: { readonly current: FilesValue };
  readonly formatContext: FormatContext;
  readonly recentAttachments: ReadonlyMap<string, string>;
  readonly inputBlocked: boolean;
  readonly setNotice: (update: string | ((current: string) => string)) => void;
  readonly onMoveToFolder: (() => void) | undefined;
  readonly onPublish: (() => void) | undefined;
  /** Says that text left the note, with an Undo. */
  readonly removed: (message: string, path?: string) => void;
};

export type NoteCommands = NoteScreenActions & {
  readonly deleteAndLeave: () => void;
  readonly duplicate: () => void;
  readonly attachImage: () => void;
  readonly exportMarkdown: () => void;
  readonly copyMarkdown: () => void;
  readonly format: (id: FormatActionId) => void;
};

/**
 * What a person can do with the open note, for its header and for the command
 * palette. The actions keep their identity between keystrokes, so typing
 * registers nothing.
 */
export function useNoteCommands({
  source,
  session,
  viewRef,
  filesRef,
  formatContext,
  recentAttachments,
  inputBlocked,
  setNotice,
  onMoveToFolder,
  onPublish,
  removed,
}: NoteCommandsInput): {
  readonly actions: NoteCommands;
  readonly copyLink: () => void;
  readonly renameNote: () => void;
  readonly nameInputRef: RefObject<HTMLInputElement | null>;
  readonly fileInputRef: RefObject<HTMLInputElement | null>;
  readonly toast: ReactNode;
  readonly dialog: ReactNode;
} {
  const { store, accountId, workspaceId, fileId } = source;
  const navigate = useNavigate();
  const { announce } = useDeleteNotice();
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formatContextRef = useRef(formatContext);
  formatContextRef.current = formatContext;
  const pathRef = session.name.path;
  const textRef = useRef(session.text);

  const insertTemplate = useInsertTemplate({
    store,
    accountId,
    workspaceId,
    viewRef,
    pathRef,
    setNotice,
  });
  const copy = useCopyNote(viewRef, workspaceId, fileId);
  const headingLinks = useHeadingLinks(viewRef, workspaceId, fileId);
  const block = useBlockActions(viewRef, source, pathRef, removed);
  const makeTask = useMakeTask(viewRef, source, inputBlocked);

  const copies = useNoteCopies(
    { ...source, recentAttachments },
    textRef,
    pathRef,
    setNotice,
  );

  /** Moves the open note to Trash, tells the person, and leaves the note. */
  const deleteAndLeave = useCallback((): void => {
    const name = displayNoteName(pathRef.current);
    const folder = folderOf(pathRef.current);
    if (folder !== '') filesRef.current.addEmptyFolder(folder);
    void session.trash().then((outcome) => {
      if (outcome === 'absent')
        setNotice(
          `${displayNoteName(baseNameOf(pathRef.current))} is not on this device yet. Try again in a moment.`,
        );
      if (outcome !== 'trashed') return;
      setNotice('');
      announce({ workspaceId, items: [{ fileId, name }] });
      void navigate(`/w/${workspaceId}`);
    });
  }, [
    session,
    pathRef,
    filesRef,
    setNotice,
    announce,
    workspaceId,
    fileId,
    navigate,
  ]);

  const duplicate = useCallback((): void => {
    void duplicateNote(store, {
      accountId,
      workspaceId,
      path: pathRef.current,
      text: session.text(),
      takenPaths: filesRef.current.namesInUse.map((entry) => entry.path),
    }).then(
      (copyId) => navigate(`/w/${workspaceId}/notes/${copyId}`),
      session.facts.writeFailed,
    );
  }, [store, accountId, workspaceId, session, pathRef, filesRef, navigate]);

  const actions = useMemo<NoteCommands>(
    () => ({
      fileId,
      deleteAndLeave,
      moveToFolder: () => onMoveToFolder?.(),
      duplicate,
      makeTask: makeTask.run,
      attachImage: () => fileInputRef.current?.click(),
      exportMarkdown: () => {
        void downloadNote(workspaceId, fileId).catch((failure: unknown) => {
          setNotice(transferFailureMessage(failure));
        });
      },
      ...copies.actions,
      copyMarkdown: copy.run,
      publish: () => onPublish?.(),
      // The row of tools and the command palette both run the command that the
      // key of the action runs.
      format: (id) => {
        if (viewRef.current !== null) runFormatAction(viewRef.current, id);
      },
      fold: (action) => {
        if (viewRef.current !== null) runFoldAction(viewRef.current, action);
      },
      foldActions: () =>
        viewRef.current === null ? [] : foldActionsOf(viewRef.current.state),
      // The palette reads the rows when it opens, so a move of the caret
      // registers nothing, and the frame imports no editor code.
      formatRows: () => formatPaletteRows(formatContextRef.current),
      blockRows: block.rows,
      headingLinkAction: headingLinks.action,
      insertTemplate,
    }),
    [
      fileId,
      workspaceId,
      deleteAndLeave,
      duplicate,
      onMoveToFolder,
      onPublish,
      copies.actions,
      copy.run,
      block.rows,
      headingLinks.action,
      makeTask.run,
      insertTemplate,
      setNotice,
      viewRef,
    ],
  );
  useRegisterNoteActions(useNoteActionsForRole(actions, inputBlocked));

  return {
    actions,
    copyLink: copy.link,
    // The name is on the screen, so a rename takes the person to it instead of
    // a dialog that asks for the same words in another box.
    renameNote: () => {
      const input = nameInputRef.current;
      if (input === null) return;
      input.focus();
      input.select();
      input.scrollLeft = 0;
    },
    nameInputRef,
    fileInputRef,
    toast: makeTask.toast ?? headingLinks.toast ?? block.toast ?? copy.toast,
    dialog: copies.dialog,
  };
}
