import { lazy, Suspense, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import {
  FolderIcon,
  IconSlot,
  Inline,
  ListRow,
  LoadingState,
  Menu,
  MoreIcon,
  Stack,
} from '@tidynotebook/ui';
import {
  rowSpacerClassName,
  treeDisclosureSlotClassName,
  treeListClassName,
  treeMessageClassName,
  treeRowClassName,
  treeRowNameClassName,
} from '../lib/tree-row.ts';
import { useFavourites } from './favourites-context.ts';
import { allNotesTitle } from './page-titles.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';
import type { SidebarTree } from './use-sidebar-tree.ts';
import { SidebarTags } from './sidebar-tags.tsx';

const NoteTree = lazy(async () => ({
  default: (await import('./tree.tsx')).NoteTree,
}));

/**
 * The root of the tree.
 *
 * It is a link and not a button, because the workspace screen is the list of
 * all notes and this row names it. It also becomes the parent of the next
 * create action and takes a drop, and the selection follows the note that
 * opens.
 */
function AllNotesRow({
  frame: {
    workspaceId,
    readOnly,
    folders,
    sidebar,
    newNote,
    newFolder,
    openDialog,
  },
  drag,
}: {
  readonly frame: ShellFrameModel;
  readonly drag: SidebarTree['drag'];
}) {
  const { pathname } = useLocation();
  const notesPath = `/w/${workspaceId}`;
  return (
    <ListRow
      as="div"
      density="tree"
      ownsTouchTarget
      className={treeRowClassName({
        wrapOnPhone: true,
        ownsTouchTarget: true,
        open: pathname === notesPath,
        selected: pathname === notesPath,
        dropTarget: drag.over === '',
      })}
      onDragOver={(event) => {
        if (!drag.accepts('')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        drag.hover('');
      }}
      onDragLeave={() => {
        if (drag.over === '') drag.hover(null);
      }}
      onDrop={(event) => {
        event.preventDefault();
        drag.drop('');
      }}
    >
      <Inline gap={1} className="ui-sidebar-leading min-w-0 flex-1">
        <IconSlot
          className={`${rowSpacerClassName} ${treeDisclosureSlotClassName}`}
          aria-hidden="true"
        />
        <Inline
          as={Link}
          gap={2}
          className={`${treeRowNameClassName} min-w-0 flex-1 coarse:h-touch-target`}
          to={notesPath}
          aria-current={pathname === notesPath ? 'page' : undefined}
          onClick={() => {
            folders.select('');
            sidebar.closeDrawer();
          }}
        >
          <span
            className="inline-flex shrink-0 items-center"
            aria-hidden="true"
          >
            <FolderIcon />
          </span>
          <span data-tree-name className="min-w-0 flex-1 truncate">
            {allNotesTitle}
          </span>
        </Inline>
      </Inline>
      {readOnly ? (
        <IconSlot className={rowSpacerClassName} />
      ) : (
        <IconSlot className={rowSpacerClassName}>
          <Menu
            label="Actions for All notes"
            icon={<MoreIcon />}
            trigger="row-action"
            triggerClassName="ui-sidebar-row-action ui-sidebar-row-menu"
            items={[
              {
                id: 'new-note',
                label: 'New note',
                onSelect: () => newNote.create(''),
              },
              {
                id: 'new-folder',
                label: 'New folder',
                onSelect: () => newFolder(''),
              },
              {
                id: 'import',
                label: 'Import notes…',
                onSelect: () => openDialog({ kind: 'import', folder: '' }),
              },
            ]}
          />
        </IconSlot>
      )}
    </ListRow>
  );
}

type SidebarFoldersProps = {
  readonly frame: ShellFrameModel;
  readonly tree: SidebarTree;
};

/**
 * The folders and the notes of the workspace, below the row of all notes. With
 * this boundary, late code in the tree cannot hide the page around it.
 */
export function SidebarFolders(props: SidebarFoldersProps): ReactNode {
  return (
    <Suspense>
      <FolderRows {...props} />
    </Suspense>
  );
}

function FolderRows({ frame, tree }: SidebarFoldersProps): ReactNode {
  const { workspaceId, fileId, files } = frame;
  const { folders, sidebar, newNote, newFolder } = frame;
  const { drag, nodes } = tree;
  const favourites = useFavourites();
  if (favourites.reading === true) return null;
  // The favourites take the names of their rows from the files. With no list
  // of the server, the names come from the notes of this device.
  const hasNames = files.shown && (files.complete || !files.listUnavailable);
  if (favourites.waits === true && !hasNames) return null;
  return (
    <>
      <Stack gap={3}>
        {favourites.list.length > 0 && favourites.List !== undefined && (
          <favourites.List frame={frame} drag={drag} />
        )}
        <Stack
          as="section"
          gap={0.5}
          pad={0}
          className="ui-sidebar-tree-items"
          aria-label="Folders"
        >
          <AllNotesRow frame={frame} drag={drag} />
          <SidebarTags
            workspaceId={workspaceId}
            onNavigate={sidebar.closeDrawer}
          />
          {!files.shown ? (
            <div className="ui-sidebar-message">
              <LoadingState shape="list" rows={4} label="Loading notes" />
            </div>
          ) : nodes.length === 0 ? (
            <p className="ui-sidebar-message text-secondary text-muted">
              {files.listUnavailable
                ? 'The note list did not load.'
                : 'No notes yet.'}
            </p>
          ) : (
            <Stack gap={0.5} pad={0} className={treeListClassName}>
              <Suspense
                fallback={
                  <LoadingState shape="list" rows={4} label="Loading notes" />
                }
              >
                <NoteTree
                  workspaceId={workspaceId}
                  nodes={nodes}
                  knownFolders={folders.known}
                  activeFileId={fileId}
                  takeSidebarAnchor={tree.takeAnchor}
                  selectedFolder={folders.selected}
                  folderReveal={frame.folderCreation}
                  folders={folders}
                  drag={drag}
                  onSelectFolder={folders.select}
                  onNavigate={sidebar.closeDrawer}
                  onNewNoteIn={newNote.create}
                  onNewFolderIn={newFolder}
                  onPublish={(scope) =>
                    frame.openDialog({ kind: 'publish', scope })
                  }
                  onAppAccess={(folder) =>
                    frame.openDialog({ kind: 'app-access', folder })
                  }
                  onExportFolder={(folder) =>
                    frame.openDialog({ kind: 'export-folder', folder })
                  }
                  onMove={(items, returnFocus) =>
                    frame.openDialog({ kind: 'move', items, returnFocus })
                  }
                />
              </Suspense>
            </Stack>
          )}
          {files.limitNotice === null ? null : (
            <p
              className="ui-sidebar-message text-secondary text-muted"
              role="status"
              aria-live="polite"
            >
              {files.limitNotice}
            </p>
          )}
        </Stack>
      </Stack>
      {drag.problem === null ? null : (
        <p className={treeMessageClassName('problem')} role="alert">
          {drag.problem}
        </p>
      )}
    </>
  );
}
