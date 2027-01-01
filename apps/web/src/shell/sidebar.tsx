import { lazy, Suspense, useRef, type ReactNode } from 'react';
import {
  CloseIcon,
  IconButton,
  LoadingState,
  Panel,
  PanelHeader,
  Region,
  Stack,
  transitionPanelScrim,
} from '@tidynotebook/ui';
import { sidebarViewLabels, type SidebarView } from '../lib/sidebar-view.ts';
import { drawerClassName, drawerTreeClassName } from './drawer.ts';
import { FrameSeparator } from './frame-separator.tsx';
import { SidebarActions } from './sidebar-actions.tsx';
import { SidebarCalendarView } from './sidebar-calendar.tsx';
import { sidebarFileDrop } from './sidebar-file-drop.ts';
import { SidebarFolders } from './sidebar-folders.tsx';
import { SidebarViewBar } from './sidebar-view-bar.tsx';
import type { ShellFrameModel } from './use-shell-frame.ts';
import { useSidebarTree } from './use-sidebar-tree.ts';
import { WorkspaceSwitcher } from './workspaces.tsx';

const TaskNavigation = lazy(async () => ({
  default: (await import('../features/tasks/navigation.tsx')).TaskNavigation,
}));
const SidebarStatus = lazy(async () => ({
  default: (await import('./sidebar-status.tsx')).SidebarStatus,
}));

/**
 * The content of the sidebar: a column of rows on the chrome plane.
 *
 * The switcher, then the row of tree actions, then the tree, then the footer
 * rows. No row of it is a filled button: the one action of a screen lives in
 * the screen.
 */
function SidebarPanel({
  frame,
}: {
  readonly frame: ShellFrameModel;
}): ReactNode {
  const { workspaceId, sidebar, openDialog } = frame;
  const { view, closeDrawer } = sidebar;
  const tree = useSidebarTree(frame);
  const fixedTop = useRef<HTMLDivElement>(null);
  const fixedBottom = useRef<HTMLDivElement>(null);
  return (
    <Panel regions pad={0} className="ui-sidebar-panel">
      <Region
        scroll="none"
        data-edge-always=""
        edge="bottom"
        pad={{ fine: 2, coarse: 3 }}
        gap={{ fine: 2, coarse: 3 }}
        elementRef={fixedTop}
        data-scroll-edge="above"
        className="ui-sidebar-top"
      >
        <PanelHeader className="ui-sidebar-header md:hidden frame-drawer:flex">
          <span className="text-title-header text-strong">
            {sidebarViewLabels[view]}
          </span>
          <IconButton
            size="toolbar"
            label="Close navigation"
            glyph={<CloseIcon />}
            onClick={closeDrawer}
          />
        </PanelHeader>
        <WorkspaceSwitcher
          workspaceId={workspaceId}
          onNavigate={closeDrawer}
          onCreate={() => openDialog({ kind: 'new-workspace' })}
          onRename={() => openDialog({ kind: 'edit-workspace' })}
          onDelete={() => openDialog({ kind: 'delete-workspace' })}
        />
        {view === 'notes' && (
          <SidebarActions frame={frame} noteOrder={tree.noteOrder} />
        )}
      </Region>
      <Region
        scroll="y"
        edge="both"
        pad={{ fine: 2, coarse: 3 }}
        className={drawerTreeClassName}
        elementRef={tree.scroller}
        above={fixedTop}
        below={fixedBottom}
        {...(view === 'notes' ? sidebarFileDrop(frame, tree.drag) : {})}
      >
        {view === 'notes' ? (
          <SidebarFolders frame={frame} tree={tree} />
        ) : view === 'tasks' ? (
          <Suspense
            fallback={
              <LoadingState shape="list" rows={6} label="Loading task lists" />
            }
          >
            <TaskNavigation
              workspaceId={workspaceId}
              onNavigate={closeDrawer}
            />
          </Suspense>
        ) : (
          <SidebarCalendarView frame={frame} />
        )}
      </Region>
      <Suspense fallback={null}>
        <SidebarStatus
          workspaceId={workspaceId}
          footerRef={fixedBottom}
          opener={sidebar.phoneButton}
        />
      </Suspense>
      <div aria-hidden="true" className="h-0 shrink-0 coarse:h-safe" />
    </Panel>
  );
}

/** The sidebar at the left edge, or the drawer that replaces it. */
export function Sidebar({
  frame,
}: {
  readonly frame: ShellFrameModel;
}): ReactNode {
  const { workspaceId, page, geometry, side, sidebar, go } = frame;
  const { modal, drawerOpen, size } = sidebar;
  function choose(view: SidebarView) {
    sidebar.chooseView(view);
    if (view === 'tasks') go(`/w/${workspaceId}/tasks/today`);
    else if (view === 'notes' && page === 'tasks') go(`/w/${workspaceId}`);
  }
  return (
    <>
      <div
        ref={sidebar.scrim}
        data-drawer-scrim=""
        className={`fixed inset-0 z-30 bg-scrim/70 ${transitionPanelScrim} ${modal ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        role="presentation"
        onClick={sidebar.closeDrawer}
      />
      <aside
        ref={sidebar.panel}
        id="notes-sidebar"
        className={drawerClassName(
          drawerOpen,
          size,
          geometry.drawer,
          geometry.settled,
        )}
        aria-label="Notes navigation"
        inert={
          side.sheetOpen || (sidebar.usesDrawer ? !drawerOpen : size.collapsed)
        }
        aria-modal={modal ? true : undefined}
        role={modal ? 'dialog' : undefined}
        tabIndex={modal ? -1 : undefined}
      >
        <SidebarViewBar
          workspaceId={workspaceId}
          view={sidebar.view}
          onChoose={choose}
          onNavigate={sidebar.closeDrawer}
        />
        <Stack className="h-full min-w-0 flex-1">
          <SidebarPanel frame={frame} />
        </Stack>
      </aside>
      <div className="contents">
        {!geometry.drawer && !modal && (
          <FrameSeparator
            edge="left"
            controls="notes-sidebar"
            {...geometry.left}
          />
        )}
      </div>
    </>
  );
}
