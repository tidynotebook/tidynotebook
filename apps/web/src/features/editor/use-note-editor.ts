import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { generateUUID } from '@tidynotebook/core';
import type {
  EditorView,
  ImageOpenRequest,
  LinkTarget,
} from '@tidynotebook/editor';
import type { LocalStore, NoteDocument, QueueEntry } from '@tidynotebook/sync';
import { useFreshness, useHeldInput } from '../../app/sync.ts';
import { noteHold } from '../../lib/input-hold.ts';
import { localWriteFailureMessage } from '../../lib/local-write.ts';
import type { FilesValue } from '../../shell/files-context.ts';
import type { NoteAcceptanceState } from './device-note.ts';
import { useEditorHistory } from './editor-history.ts';
import { useOpeningFocus } from './opening-focus.ts';
import { useRemovalUndo } from './removal-undo.tsx';
import { useImageUpload } from './image-upload.ts';
import { useAttachmentUrls } from './note-editor-attachments.ts';
import { useNoteLinkSource } from './note-link-source.ts';
import { useReportLiveConnection } from './note-save-hooks.ts';
import { useNoteMemory } from './note-memory.ts';
import { blocksInput } from './open-note.ts';
import { useNoteTags } from './use-note-tags.ts';
import { useEditorView } from './use-editor-view.ts';
import { useEditorLiveBinding, useNoteAccess } from './use-live-note.ts';
import { useNoteCommands, type NoteCommands } from './use-note-commands.ts';
import {
  useNoteSaving,
  useNoteSession,
  useRestoring,
} from './use-note-session.ts';
import { useRichResolvers } from './use-rich-resolvers.ts';
import { useSlashMenu } from './use-slash-menu.ts';

/** Props of the editing surface. The text and the document are read once. */
export type NoteEditorProps = {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly baseRevisionId: string | null;
  readonly initialAcceptance?: NoteAcceptanceState | undefined;
  readonly initialText: string;
  readonly readOnly?: boolean | undefined;
  readonly linkNotice?: ReactNode;
  /**
   * The document of the note as this device holds it, with its generation,
   * or `null` for a note it has not received yet.
   *
   * The editor binds to this document, so the text a person edits and the
   * text of the note are one value. Work from another device joins the open
   * editor instead of waiting for a reload, and a save carries only the work
   * of this device. Every write of the editor names the generation, so its
   * work never enters a document of another one.
   */
  readonly initialDocument?: NoteDocument | null | undefined;
  /** The document holds work that no version of this device holds. */
  readonly initiallyUnversioned?: boolean | undefined;
  readonly initialPath: string;
  readonly initialWorkingCopyId?: string | undefined;
  readonly initialSequence?: number | undefined;
  /** When this device made the note, for a note that it just made. */
  readonly madeAt?: number | null | undefined;
  /** A new note or a note from the search: the caret goes into its text. */
  readonly focusText?: boolean | undefined;
  /** Selects a new name on first focus; by default it follows focusText. */
  readonly selectNameOnFirstFocus?: boolean | undefined;
  readonly onOpenLink?: ((target: LinkTarget) => void) | undefined;
  readonly onQueued?: ((entry: QueueEntry | null) => void) | undefined;
  /** Opens the Move to folder dialog that the note screen owns. */
  readonly onMoveToFolder?: (() => void) | undefined;
  /** Opens the Publish dialog that the note screen owns. */
  readonly onPublish?: (() => void) | undefined;
  /** Reloads the note when a new document generation cannot join the editor. */
  readonly onHeadReplaced?: (() => void) | undefined;
};

/** The props, with calls that keep their identity between renders. */
export type NoteEditorBodyProps = Omit<
  NoteEditorProps,
  'onOpenLink' | 'onQueued' | 'onHeadReplaced'
> & {
  readonly onOpenLink: (target: LinkTarget) => void;
  readonly onQueued: (entry: QueueEntry | null) => void;
  readonly onHeadReplaced: () => void;
  readonly filesRef: { readonly current: FilesValue };
};

export type NoteEditorModel = ReturnType<typeof useNoteEditor>;

/** The state of one open note, which its views share. */
export function useNoteEditor(props: NoteEditorBodyProps) {
  const { store, accountId, workspaceId, fileId, filesRef } = props;
  const { initialText, initialWorkingCopyId, focusText = false } = props;
  const document = props.initialDocument ?? null;
  const source = { store, accountId, workspaceId, fileId };
  const viewRef = useRef<EditorView | null>(null);
  const access = useNoteAccess(props.readOnly ?? false);
  const { readOnly } = access;
  const workingCopyId = useMemo(
    () => initialWorkingCopyId ?? generateUUID(),
    [initialWorkingCopyId],
  );

  const scan = useRef((_text: string): void => {});
  const { session, screen, accepted, onServer, rootRef } = useNoteSession(
    {
      ...source,
      workingCopyId,
      openedSequence: props.initialSequence ?? 0,
      openedDraft: initialWorkingCopyId !== undefined,
      openedStored:
        document !== null && props.initiallyUnversioned !== undefined,
      openedUnversioned: props.initiallyUnversioned ?? false,
      readOnly,
      notesInUse: () => filesRef.current.namesInUse,
      onQueued: props.onQueued,
      onReplaced: props.onHeadReplaced,
      scanAttachments: (text) => scan.current(text),
    },
    {
      text: initialText,
      path: props.initialPath,
      document,
      baseRevisionId: props.baseRevisionId,
      acceptance: props.initialAcceptance ?? 'unsent',
    },
  );
  const { work } = session;
  const frozen = useSyncExternalStore(work.onFreeze, work.frozen);
  const hold = useHeldInput();
  const [isHeld] = useState(() =>
    noteHold(hold, onServer, props.madeAt ?? null),
  );
  const held = useSyncExternalStore(hold.subscribe, isHeld);
  const updating = held || frozen;
  const inputBlocked = blocksInput({ readOnly, updating: held, frozen });
  // The answer of the store ends most holds before a person sees them.
  const showsUpdating = useFreshness().kind === 'checking' ? updating : frozen;
  const name = useSyncExternalStore(
    session.name.view.subscribe,
    session.name.view.get,
  );
  const storageError = useSyncExternalStore(
    session.facts.storageError.subscribe,
    session.facts.storageError.get,
  );
  // A paste or an action that the store refused, one cause at a time.
  const [notice, setNotice] = useState('');
  const pathRef = session.name.path;

  const editing = { source, viewRef, pathRef, screen, readOnly, inputBlocked };
  const upload = useImageUpload(editing);
  const attachments = useAttachmentUrls(
    source,
    pathRef,
    initialText,
    upload.recentAttachments,
  );
  scan.current = attachments.scan;
  const [openImage, setOpenImage] = useState<ImageOpenRequest | null>(null);
  const removalUndo = useRemovalUndo(viewRef);
  const history = useEditorHistory(viewRef);
  const commandsRef = useRef<NoteCommands | null>(null);
  const slashMenu = useSlashMenu({ fileId, filesRef, commandsRef });
  const surface = useEditorView({
    viewRef,
    session,
    screen,
    fileId,
    workingCopyId,
    inputBlocked,
    rich: useRichResolvers({
      attachmentUrls: attachments.attachmentUrls,
      pathRef,
      openImage: setOpenImage,
    }),
    slashMenu,
    onOpenLink: props.onOpenLink,
    tags: useNoteTags(store, accountId, workspaceId),
    ...useNoteMemory(source, props.initialPath),
    changed: removalUndo.clear,
    watchHistory: history.watch,
  });
  useOpeningFocus(viewRef, { fileId, readOnly, inputBlocked, focusText });
  useNoteLinkSource(workingCopyId, viewRef, pathRef);
  useNoteSaving(session, workingCopyId, readOnly);

  const commands = useNoteCommands({
    source,
    session,
    viewRef,
    filesRef,
    formatContext: surface.formatContext,
    recentAttachments: upload.recentAttachments,
    inputBlocked,
    setNotice,
    onMoveToFolder: props.onMoveToFolder,
    onPublish: props.onPublish,
    removed: removalUndo.removed,
  });
  commandsRef.current = commands.actions;
  const live = useEditorLiveBinding({
    ...source,
    epoch: document?.epoch ?? null,
    accepted,
    hold: screen.holdNote,
    work,
    readOnly: access.readOnlyRef,
    freeze: session.versions.saveForAccess,
    onAccess: access.setLiveRole,
  });
  useReportLiveConnection(live.status);

  return {
    source,
    initialText,
    rootRef,
    readOnly,
    restoring: useRestoring(props.initialAcceptance, accepted),
    inputBlocked,
    updating,
    showsUpdating,
    live,
    name,
    typeName: session.name.type,
    commitName: session.commitName,
    revertName: session.name.revert,
    selectName: props.selectNameOnFirstFocus ?? focusText,
    commands,
    writeFailure: localWriteFailureMessage(storageError),
    notice,
    upload,
    surface,
    history,
    view: useCallback(() => viewRef.current, []),
    path: () => pathRef.current,
    openLink: props.onOpenLink,
    focusNote: () => viewRef.current?.focus(),
    image: {
      open: openImage,
      close: () => setOpenImage(null),
      removed: () => removalUndo.removed('Image removed from note.'),
    },
    toast: removalUndo.toast ?? commands.toast,
  };
}
