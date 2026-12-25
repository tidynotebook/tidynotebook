/**
 * The one-pane note editor screen.
 *
 * One mounted `NoteEditor` owns exactly one CodeMirror view and one working
 * copy. A key changes only the editor: it sets no React state and writes
 * nothing to the store. One local write takes the work of a burst after a
 * pause, and a version follows a longer pause, a blur, or Ctrl + S. The React
 * tree may rerender and the theme may change as often as it wants. Neither
 * action replaces the editor document, so undo history, IME composition,
 * selection, and clipboard content survive them.
 *
 * File identity follows the local-first rule. Edits and renames are drafts.
 * Save and Delete create versions that the foreground sync engine submits.
 * This screen never calls `fetch` and never builds a request URL by hand.
 *
 * `note-session.ts` holds the state of the note, `use-note-editor.ts` connects
 * it to React, and the components here show it.
 */
import { memo, useMemo, useRef, type ReactNode } from 'react';
import type { LinkTarget } from '@tidynotebook/editor';
import type { QueueEntry } from '@tidynotebook/sync';
import { Inset, noteEditorGutterClassName } from '@tidynotebook/ui';
import { noteRowClassName } from '../../lib/note-column.ts';
import { useFiles } from '../../shell/files-context.ts';
import { ActiveNoteScope } from './active-note.tsx';
import { FoundPlaceTarget } from './found-place.tsx';
import { HeadingLinkTarget } from './heading-links.tsx';
import { NotePresence } from './live-note.tsx';
import { LongNoteMetricsScope } from './long-note-metrics.tsx';
import { NoteFrame } from './note-frame.tsx';
import { NoteHeaderActions } from './note-header-actions.tsx';
import { NoteHeader } from './note-header.tsx';
import { NoteSide } from './note-side.tsx';
import {
  useNoteEditor,
  type NoteEditorBodyProps,
  type NoteEditorProps,
} from './use-note-editor.ts';

/**
 * The note screen and the scope of the note it opens.
 *
 * The scope wraps the editor and the outline panel together, and nothing more,
 * because those two are the only parts that share the open editor. The loader
 * keys this component by file, so each note gets its own scope and a panel
 * never reads the editor of the note before it. A person who leaves the note
 * route unmounts the scope with the screen.
 */
export function NoteEditor(props: NoteEditorProps): ReactNode {
  // The note list changes with every write of the area. The editor reads it
  // only at a boundary, such as a version or a rename, so it reads it through
  // a reference and a new list renders no part of the note.
  const files = useFiles();
  const filesRef = useRef(files);
  filesRef.current = files;
  // The screen above passes new callbacks on each of its renders. The body
  // reads them through stable ones, so a render above renders no part of the
  // note.
  const propsRef = useRef(props);
  propsRef.current = props;
  const stable = useMemo(
    () => ({
      onOpenLink: (target: LinkTarget): void => {
        propsRef.current.onOpenLink?.(target);
      },
      onQueued: (entry: QueueEntry | null): void => {
        propsRef.current.onQueued?.(entry);
      },
      onMoveToFolder: (): void => {
        propsRef.current.onMoveToFolder?.();
      },
      onPublish: (): void => {
        propsRef.current.onPublish?.();
      },
      onHeadReplaced: (): void => {
        propsRef.current.onHeadReplaced?.();
      },
    }),
    [],
  );
  return (
    <ActiveNoteScope>
      <HeadingLinkTarget />
      <FoundPlaceTarget />
      <LongNoteMetricsScope initialText={props.initialText}>
        <NoteEditorBody
          {...props}
          onOpenLink={stable.onOpenLink}
          onQueued={stable.onQueued}
          onMoveToFolder={props.onMoveToFolder && stable.onMoveToFolder}
          onPublish={props.onPublish && stable.onPublish}
          onHeadReplaced={stable.onHeadReplaced}
          filesRef={filesRef}
        />
      </LongNoteMetricsScope>
    </ActiveNoteScope>
  );
}

/** The live editing surface of one file. */
const NoteEditorBody = memo(function NoteEditorBody(
  props: NoteEditorBodyProps,
): ReactNode {
  const note = useNoteEditor(props);
  const { source, live, commands, upload } = note;
  const { actions } = commands;
  return (
    <Inset
      as="div"
      className="flex h-full min-w-0 flex-col"
      ref={note.rootRef}
      data-live-connection={live.status ?? undefined}
    >
      <NoteHeader
        fileId={source.fileId}
        name={note.name.name}
        nameError={note.name.problem}
        readOnly={note.inputBlocked}
        nameInputRef={commands.nameInputRef}
        selectOnFirstFocus={note.selectName}
        onNameChange={note.typeName}
        onNameCommit={note.commitName}
        onNameRevert={note.revertName}
        onNameDone={note.focusNote}
      />
      <NoteHeaderActions
        workspaceId={source.workspaceId}
        readOnly={note.readOnly}
        updating={note.updating}
        fileId={source.fileId}
        onRename={commands.renameNote}
        presence={<NotePresence people={live.others} />}
        initialText={note.initialText}
        onCopyText={actions.copyMarkdown}
        onCopyLink={commands.copyLink}
        onMoveToFolder={props.onMoveToFolder}
        onDuplicate={actions.duplicate}
        onAttachImage={actions.attachImage}
        onExport={actions.exportMarkdown}
        onExportHtml={actions.exportHtml}
        onPrint={actions.printNote}
        onShare={actions.share}
        onPublish={props.onPublish}
        onDelete={actions.deleteAndLeave}
      />
      <div
        ref={note.surface.marginRef}
        className={`flex overflow-hidden flex-1 flex-col ${noteEditorGutterClassName()}`}
      >
        <input
          ref={commands.fileInputRef}
          className="hidden"
          type="file"
          accept="image/*"
          multiple
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event): void => {
            const chosen = Array.from(event.target.files ?? []);
            event.target.value = '';
            upload.upload(chosen);
          }}
        />
        <div className={noteRowClassName()}>
          <NoteFrame note={note} linkNotice={props.linkNotice} />
          <NoteSide
            {...source}
            text={note.initialText}
            restoring={note.restoring}
          />
        </div>
      </div>
      {note.toast}
      {commands.dialog}
    </Inset>
  );
});
