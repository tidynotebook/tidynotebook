import { lazy, Suspense, type ReactNode } from 'react';
import type { PublicationScope } from '@tidynotebook/core';
import { deferredDialog } from '@tidynotebook/ui';
import { ExportFolderDialog } from '../features/export/export-folder-dialog-entry.tsx';
import {
  MoveItemsDialog,
  NewFolderDialog,
  ReadOnlyFolderDialog,
} from '../features/folders/folders.tsx';
import { ImportDialog } from '../features/import/import-dialog-entry.tsx';
import type { ImportInput } from '../features/import/sources.ts';
import { PublishDialog } from '../features/publishing/publish-dialog-entry.tsx';
import type { DragItem } from '../lib/folder-moves.ts';
import type { SavedSearch } from '../lib/saved-search.ts';
import { workspaceAfterRemoval } from '../lib/workspace-choice.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';
import {
  DeleteWorkspaceDialog,
  EditWorkspaceDialog,
  NewWorkspaceDialog,
} from './workspaces.tsx';

const StartNoteDialog = lazy(async () => ({
  default: (await import('./start-note-dialog.tsx')).StartNoteDialog,
}));

const RenameSearchDialog = deferredDialog(
  async () => ({
    default: (await import('./rename-search-dialog.tsx')).RenameSearchDialog,
  }),
  'Rename the saved search',
);

/**
 * The one dialog that the frame shows.
 *
 * The frame owns it and not the sidebar: the sidebar is transformed so it
 * slides, and a transform makes its box the containing block of a
 * `position: fixed` child, which would trap a dialog inside the width of the
 * sidebar.
 */
export type FrameDialog =
  | { readonly kind: 'new-workspace' | 'edit-workspace' | 'delete-workspace' }
  /** A shortcut of the icon asks for a new note. */
  | { readonly kind: 'start-note' }
  /** `parent` is the folder that receives the new one. */
  | { readonly kind: 'new-folder'; readonly parent: string }
  | { readonly kind: 'publish'; readonly scope: PublicationScope }
  | { readonly kind: 'rename-search'; readonly search: SavedSearch }
  | {
      readonly kind: 'app-access' | 'export-folder';
      readonly folder: string;
    }
  | {
      readonly kind: 'import';
      /** The folder that receives the files. */
      readonly folder?: string;
      /** The files of a drop. */
      readonly input?: ImportInput;
    }
  | {
      readonly kind: 'move';
      readonly items: readonly DragItem[];
      /** Gives the focus back to the tree, when the tree asked. */
      readonly returnFocus?: () => void;
    };

/** The dialog of one folder of the tree. */
function FolderDialog({
  frame,
}: {
  readonly frame: ShellFrameModel;
}): ReactNode {
  const { workspaceId, dialog, closeDialog } = frame;
  if (dialog?.kind === 'app-access')
    return (
      <ReadOnlyFolderDialog
        open
        onClose={() => closeDialog('app-access')}
        workspaceId={workspaceId}
        folder={dialog.folder}
      />
    );
  if (dialog?.kind === 'export-folder')
    return (
      <ExportFolderDialog
        open
        onClose={() => closeDialog('export-folder')}
        store={frame.store}
        accountId={frame.accountId}
        workspaceId={workspaceId}
        folder={dialog.folder}
        notes={frame.files.notes}
      />
    );
  return null;
}

export function FrameDialogs({
  frame,
}: {
  readonly frame: ShellFrameModel;
}): ReactNode {
  const { workspaceId, workspace, workspaces, openWorkspace, dialog } = frame;
  const { files, folders, sidebar, closeDialog } = frame;
  return (
    <>
      {openWorkspace === null ? null : (
        <>
          <NewWorkspaceDialog
            open={dialog?.kind === 'new-workspace'}
            onClose={() => closeDialog('new-workspace')}
            workspaces={workspaces}
            onCreated={(created) => {
              // The server answered with the whole workspace, so the list
              // already holds it before the address names it.
              workspace.adopt(created);
              frame.go(`/w/${created.workspaceId}`);
              sidebar.closeDrawer();
            }}
          />
          <EditWorkspaceDialog
            open={dialog?.kind === 'edit-workspace'}
            onClose={() => closeDialog('edit-workspace')}
            workspace={openWorkspace}
            workspaces={workspaces}
            onSaved={workspace.reload}
          />
          <DeleteWorkspaceDialog
            open={dialog?.kind === 'delete-workspace'}
            onClose={() => closeDialog('delete-workspace')}
            workspace={openWorkspace}
            onDeleted={() => {
              const next = workspaceAfterRemoval(workspaces, workspaceId);
              workspace.forget(workspaceId);
              if (next !== null) frame.go(`/w/${next.workspaceId}`);
              sidebar.closeDrawer();
            }}
          />
        </>
      )}
      <NewFolderDialog
        open={dialog?.kind === 'new-folder'}
        onClose={() => closeDialog('new-folder')}
        folders={folders.known}
        parent={dialog?.kind === 'new-folder' ? dialog.parent : ''}
        onCreated={frame.folderCreation.onCreated}
      />
      <ImportDialog
        open={dialog?.kind === 'import'}
        onClose={() => closeDialog('import')}
        onShow={() => frame.openDialog({ kind: 'import' })}
        store={frame.store}
        accountId={frame.accountId}
        workspaceId={workspaceId}
        folders={folders.known}
        folder={dialog?.kind === 'import' ? dialog.folder : undefined}
        input={dialog?.kind === 'import' ? dialog.input : undefined}
      />
      {dialog?.kind === 'start-note' && (
        <Suspense fallback={null}>
          <StartNoteDialog
            onClose={() => closeDialog('start-note')}
            onStart={frame.newNote.create}
          />
        </Suspense>
      )}
      {dialog?.kind === 'rename-search' && (
        <RenameSearchDialog
          open
          search={dialog.search}
          onClose={() => closeDialog('rename-search')}
        />
      )}
      {dialog?.kind === 'publish' && (
        <Suspense fallback={null}>
          <PublishDialog
            open
            onClose={() => closeDialog('publish')}
            workspaceId={workspaceId}
            scope={dialog.scope}
            notes={files.notes}
          />
        </Suspense>
      )}
      <FolderDialog frame={frame} />
      {dialog?.kind === 'move' && frame.accountId !== null && (
        <MoveItemsDialog
          open
          onClose={() => closeDialog('move')}
          store={frame.store}
          accountId={frame.accountId}
          workspaceId={workspaceId}
          area={files}
          folders={folders.known}
          emptyFolders={files.emptyFolders}
          items={dialog.items}
          returnFocus={dialog.returnFocus}
          onFolderMoved={files.moveEmptyFolders}
        />
      )}
    </>
  );
}
