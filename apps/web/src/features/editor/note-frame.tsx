import type { ClipboardEvent, DragEvent, ReactNode } from 'react';
import { Inset, noteEditorHostClassName } from '@tidynotebook/ui';
import { noteFrameClassName } from '../../lib/note-column.ts';
import { FormatToolbar } from './format-toolbar.tsx';
import { LinkPreview } from './link-preview.tsx';
import { ImageViewer } from './image-viewer.tsx';
import { UpdatingNotice, ViewerNotice } from './live-note.tsx';
import { NoteNotices } from './note-notices.tsx';
import { NoteScrollEdges } from './note-scroll-edges.tsx';
import { CodeLanguageMenu } from './code-language-menu.tsx';
import { TableMenu } from './table-menu.tsx';
import type { NoteEditorModel } from './use-note-editor.ts';

/** The text of the note with its notices, its tools and its menus. */
export function NoteFrame({
  note,
  linkNotice,
}: {
  readonly note: NoteEditorModel;
  readonly linkNotice: ReactNode;
}): ReactNode {
  const { surface, history, upload, image } = note;
  const { codeLanguage, linkPreview, tableMenu } = surface;

  function takeImages(
    event: ClipboardEvent | DragEvent,
    transfer: DataTransfer | null,
    point?: { readonly x: number; readonly y: number },
  ): void {
    if (note.inputBlocked) return;
    const files = Array.from(transfer?.files ?? []);
    if (!files.some((file) => file.type.startsWith('image/'))) return;
    event.preventDefault();
    upload.upload(files, point);
  }

  return (
    <div className={noteFrameClassName()} data-scroll-frame="">
      <NoteNotices
        {...note.source}
        linkNotice={linkNotice}
        pathError={note.name.problem}
        writeFailure={note.writeFailure}
        editorNotice={note.notice}
        images={upload.waiting}
      />
      {/* The tools use the one editor and its local history. */}
      {note.readOnly ? (
        <ViewerNotice />
      ) : note.showsUpdating ? (
        <UpdatingNotice />
      ) : (
        <FormatToolbar
          context={surface.formatContext}
          onFormat={note.commands.actions.format}
          history={history.state}
          onHistory={history.run}
        />
      )}
      {tableMenu === null ? null : (
        <TableMenu
          request={tableMenu}
          view={note.view}
          onClose={surface.closeTableMenu}
        />
      )}
      {codeLanguage === null ? null : (
        <CodeLanguageMenu
          request={codeLanguage}
          view={note.view}
          onClose={surface.closeCodeLanguage}
        />
      )}
      {linkPreview === null ? null : (
        <LinkPreview
          source={note.source}
          request={linkPreview}
          sourcePath={note.path()}
          onOpen={note.openLink}
          onClose={(returnFocus) => {
            surface.closeLinkPreview();
            if (returnFocus) note.focusNote();
          }}
        />
      )}
      <Inset
        ref={surface.containerRef}
        as="div"
        className={noteEditorHostClassName()}
        onPaste={(event) => takeImages(event, event.clipboardData)}
        onDrop={(event) =>
          takeImages(event, event.dataTransfer, {
            x: event.clientX,
            y: event.clientY,
          })
        }
      />
      <NoteScrollEdges />
      <ImageViewer
        image={image.open}
        onRemoved={image.removed}
        onClose={image.close}
        returnFocus={() => {
          if (!image.open?.focusOpener()) note.focusNote();
        }}
      />
    </div>
  );
}
