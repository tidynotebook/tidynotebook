import { useEffect, type ReactNode } from 'react';
import { Outlet, useParams } from 'react-router';
import {
  ApplicationContent,
  buttonClassName,
  FrameSideTarget,
  PageBackProvider,
  pageGutter,
} from '@tidynotebook/ui';
import { SyncProvider } from '../app.tsx';
import { useWorkspaceSync } from '../app/workspace-sync.ts';
import { DailyNotesProvider } from '../features/daily-notes/daily-notes.tsx';
import { NoteActionsScope } from '../features/editor/note-actions.tsx';
import { NoteSaveScope } from '../features/editor/save-status.tsx';
import { TaskMembersProvider } from '../features/tasks/members.tsx';
import { TemplatesProvider } from '../features/templates/templates.tsx';
import {
  DeleteNoticeBar,
  DeleteNoticeProvider,
} from '../features/trash/trash.tsx';
import { ApplicationNotices } from './application-notices.tsx';
import { BackLink } from './back-link.tsx';
import { ClosedLinks } from './closed-links.tsx';
import { closeLoadedDeviceSearch } from './device-search-loader.ts';
import { FavouritesProvider } from './favourites.tsx';
import { FilesProvider } from './files.tsx';
import { FrameDialogs } from './frame-dialogs.tsx';
import { FrameHeader } from './frame-header.tsx';
import { HeaderSlotProvider } from './header-slot.tsx';
import { ReadOnlyMoves } from './read-only-move.tsx';
import { SettingsModalHost } from './settings-modal.tsx';
import { PaletteStepContext } from './palette-step-context.ts';
import { SidePanel } from './side-panel-view.tsx';
import { Sidebar } from './sidebar.tsx';
import { skipToContent } from './skip-to-content.ts';
import { useTagLook } from './tag-knowledge.ts';
import { useShellFrame } from './use-shell-frame.ts';
import { useViewportFit } from './viewport-fit.ts';
import { WorkspaceToasts } from './workspace-toasts.tsx';
import { RequireCurrentWorkspace } from './workspaces.tsx';

/**
 * The application shell: one frame for every signed in screen.
 *
 * The header is one row of 44 px and it is the context of the route. Left: the
 * drawer toggle below `md`, the sidebar toggle from `md` up, then the
 * breadcrumb of `lib/breadcrumb.ts`. Then the actions of the route, through the
 * one `HeaderSlot` of `./header-slot.tsx`, which the screen below fills. Right:
 * Search, which opens the command palette at every width, and the account
 * avatar. The wordmark is not here: it belongs to the sign in and setup
 * screens, and the workspace name is the identity a person works under. Every
 * distance in that row comes from the layout scale of
 * `packages/ui/src/theme.css`.
 *
 * The last part of the breadcrumb is a slot as well. A route that writes that
 * part itself claims `HeaderLeafSlot`, which is how the note route makes its
 * name the one editable name of the screen. A phone carries five controls where
 * it carried seven, and the gap is one step below the medium width, which is
 * what leaves the name its room.
 *
 * The sidebar is a column of rows: the workspace switcher, one row of icon
 * actions for the tree (New note, New folder, Sort notes, and Expand or
 * Collapse all folders), the tree and the footer. Search is not one of them:
 * the header carries it at every width and `Cmd or Ctrl + P` opens it from the
 * keyboard, so the row it held is space the tree has now. No row of it is a
 * filled button, because the one action of a screen lives in the screen. Its
 * width and its collapse state belong to the person and live in browser
 * settings, where `./frame-size.ts` reads the width and `./drawer.ts` turns one
 * state into classes. Every route below owns exactly one `main` landmark.
 *
 * The tree marks two things at once: the note the screen shows, and the
 * folder that a create action uses as its parent. `lib/tree-row.ts` holds
 * which mark each one takes, and `lib/folder-selection.ts` holds which folder
 * is the parent. Both marks are fills and neither is an edge. The tree itself
 * is `./tree.tsx`: one list of rows with the tree role, a selection of many
 * rows, one menu for a row and a rename in place.
 *
 * The workspace is an explicit container that the person chooses. The
 * switcher is the first row of the sidebar, so it reads as the container of
 * everything below it, and the workspace stays in the address so a note keeps
 * a stable link. `./workspaces.tsx` owns it.
 */
export function Shell(): ReactNode {
  const params = useParams();
  const workspaceId =
    typeof params.workspaceId === 'string' ? params.workspaceId : '';
  // NoteSaveScope and NoteActionsScope wrap the frame, not sit inside it, so
  // the frame reads what the open note screen registers. The screen mounts in
  // the Outlet below the frame and writes into these scopes; the frame reads
  // them to build the command palette and to time the persistence prompt.
  // HeaderSlotProvider wraps both the header and the routes under it, so the
  // actions a route places reach the one slot of the frame.
  return (
    <RequireCurrentWorkspace workspaceId={workspaceId}>
      <FavouritesProvider workspaceId={workspaceId}>
        <FilesProvider workspaceId={workspaceId}>
          <DailyNotesProvider workspaceId={workspaceId}>
            <TemplatesProvider workspaceId={workspaceId}>
              <NoteSaveScope>
                <NoteActionsScope>
                  <HeaderSlotProvider>
                    <TaskMembersProvider workspaceId={workspaceId}>
                      <ShellFrame workspaceId={workspaceId} />
                    </TaskMembersProvider>
                  </HeaderSlotProvider>
                </NoteActionsScope>
              </NoteSaveScope>
            </TemplatesProvider>
          </DailyNotesProvider>
        </FilesProvider>
      </FavouritesProvider>
    </RequireCurrentWorkspace>
  );
}

/** The frame of one open notes area. */
function ShellFrame({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  // The frame is the visible part of the screen, so iOS cannot scroll it
  // away under an open keyboard.
  useViewportFit();
  const frame = useShellFrame(workspaceId);
  const sync = useWorkspaceSync(frame.store, frame.accountId, workspaceId);
  useTagLook(frame.store, frame.accountId, workspaceId);
  // The notes of the device stay in the worker of the search only while the
  // frame lives for one account, so a sign out or a switch of account leaves
  // no text of a note behind.
  useEffect(() => () => closeLoadedDeviceSearch(), [frame.accountId]);
  const { geometry, side, sidebar, palette, shortcuts } = frame;
  const behindModal = sidebar.modal || side.sheetOpen;
  return (
    <SyncProvider value={sync}>
      <DeleteNoticeProvider>
        <div
          ref={geometry.frame}
          data-frame-drawer={geometry.drawer || undefined}
          data-frame-left={sidebar.size.collapsed ? 'hidden' : 'open'}
          data-frame-right={
            side.visible ? (side.overlay ? 'overlay' : 'open') : 'hidden'
          }
          data-scroll-frame=""
          className="flex h-viewport flex-col bg-app text-strong"
        >
          <div
            ref={geometry.measure}
            aria-hidden="true"
            className={`absolute invisible pointer-events-none box-content w-frame-measure h-0 right-full ${pageGutter}`}
          />
          <a
            inert={sidebar.modal}
            className={buttonClassName({
              variant: 'primary',
              size: 'compact',
              className:
                'fixed left-2 top-2 z-50 -translate-y-20 focus-visible:translate-y-0',
            })}
            href="#notes-content"
            onClick={skipToContent}
          >
            Skip to content
          </a>
          <FrameHeader frame={frame} />
          <Sidebar frame={frame} />
          <ApplicationContent
            id="notes-content"
            inert={behindModal}
            sideRegion={side.visible && !side.overlay}
            sidebar={!sidebar.size.collapsed && !geometry.drawer}
          >
            <ApplicationNotices frame={frame} sync={sync} />
            {/*
              Every page header of the frame draws the one back control, to
              the page above it.
            */}
            <PageBackProvider value={<BackLink />}>
              <FrameSideTarget.Provider value={side.context}>
                <PaletteStepContext.Provider value={frame.openStep}>
                  <Outlet />
                </PaletteStepContext.Provider>
              </FrameSideTarget.Provider>
            </PageBackProvider>
          </ApplicationContent>
          <SidePanel frame={frame} />
          <DeleteNoticeBar />
          <ReadOnlyMoves workspaceId={workspaceId} />
          <ClosedLinks key={workspaceId} workspaceId={workspaceId} />
          {palette.View && (
            <palette.View
              open={palette.open}
              step={palette.step}
              onOpenChange={palette.setOpen}
              notes={frame.files.notes}
              store={frame.store}
              accountId={frame.accountId}
              frame={frame.paletteFrame}
            />
          )}
          <SettingsModalHost
            workspaceId={workspaceId}
            onImport={
              frame.readOnly
                ? undefined
                : () => frame.openDialog({ kind: 'import', folder: '' })
            }
          />
          <WorkspaceToasts workspaceId={workspaceId} />
          {frame.signOut.dialog}
          {shortcuts.open && shortcuts.View && (
            <shortcuts.View open onClose={() => shortcuts.setOpen(false)} />
          )}
          <FrameDialogs frame={frame} />
        </div>
      </DeleteNoticeProvider>
    </SyncProvider>
  );
}
