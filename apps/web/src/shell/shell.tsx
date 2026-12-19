import { useOpenPortal } from '../features/accounts/open-portal.ts';
import { planActionPath, planMenuLabel } from '../lib/hosted-plan.ts';
import { WorkspaceToasts } from './workspace-toasts.tsx';
import { FreshnessBadge } from './freshness-badge.tsx';
import {
  Inline,
  ApplicationContent,
  transitionPanelScrim,
  FileTextIcon,
  FrameNotices,
  Panel,
  PanelHeader,
  PhoneSheetHeader,
  useToolbarOverflow,
  Stack,
  Region,
  fixedRegionClasses,
  IconSlot,
  Toolbar,
  IconButton,
  ListRow,
  AnchoredMenu,
  avatarClassName,
  Button,
  buttonClassName,
  CloseIcon,
  FolderIcon,
  LoadingState,
  Menu,
  MenuIcon,
  MoreIcon,
  type MenuItem,
  usePhonePicker,
  type MenuAnchor,
  focusOutline,
  FrameSideTarget,
  frameSideClass,
  frameSideSheetClass,
  Notice,
  PageBackProvider,
  pageGutter,
  PanelLeftIcon,
  SearchIcon,
  transitionSurface,
} from '@tidynotebook/ui';

import { useNavigationDrawer } from './use-navigation-drawer.ts';
import {
  captureSidebarAnchor,
  type SidebarScrollAnchor,
} from './sidebar-scroll-anchor.ts';
/**
 * The application shell: one frame for every signed in screen.
 *
 * The header is one row of 44 px and it is the context of the route
 * (decision 0064). Left: the drawer toggle below `md`, the sidebar toggle
 * from `md` up, then the breadcrumb of `lib/breadcrumb.ts`. Then the actions
 * of the route, through the one `HeaderSlot` of `./header-slot.tsx`, which
 * the screen below fills. Right: Search, which opens the command palette at
 * every width, and the account avatar. The wordmark is not here: it belongs
 * to the sign in and setup screens, and the workspace name is the identity a
 * person works under. Every distance in that row comes from the layout scale
 * of `apps/web/src/tailwind.css`.
 *
 * The last part of the breadcrumb is a slot as well. A route that writes that
 * part itself claims `HeaderLeafSlot`, which is how the note route makes its
 * name the one editable name of the screen (decision 0069). A phone carries
 * five controls where it carried seven, and the gap is one step below the
 * medium width, which is what leaves the name its room.
 *
 * The sidebar is a column of rows: the workspace switcher, one row of icon
 * actions for the tree (New note, New folder, Sort notes, and Expand or
 * Collapse all folders), the tree and the footer (decision 0093). Search is
 * not one of them: the header carries it at every width and `Cmd or Ctrl + P`
 * opens it from the keyboard, so the row it held is space the tree has now
 * (decision 0069). No row of it is a filled button, because the one
 * action of a screen lives in the screen (decision 0062). Its width and its
 * collapse state belong to the person and live in browser settings, where
 * `./frame-size.ts` reads the width and `./drawer.ts` turns one state into
 * classes. Every route below owns exactly one `main` landmark.
 *
 * The tree marks two things at once: the note the screen shows, and the
 * folder that a create action uses as its parent. `lib/tree-row.ts` holds
 * which mark each one takes, and `lib/folder-selection.ts` holds which folder
 * is the parent. Both marks are fills and neither is an edge. The tree itself
 * is `./tree.tsx`: one list of rows with the tree role, a selection of many
 * rows, one menu for a row and a rename in place (record 0164).
 *
 * The workspace is an explicit container that the person chooses. The
 * switcher is the first row of the sidebar, so it reads as the container of
 * everything below it, and the workspace stays in the address so a note keeps
 * a stable link. `./workspaces.tsx` owns it and record 0049 states why it is
 * there.
 */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router';

import { trashPageGlyph } from '../lib/delete-label.ts';
import { SyncProvider } from '../app.tsx';
import { useLocalStore } from '../app/store.ts';
import { useSession } from '../app/session.ts';
import { useSyncSession } from '../app/sync.ts';
import { useTheme } from '../app/theme.ts';
import { useWorkspace, useWorkspaceRole } from '../app/workspace.ts';
import { useWorkspaceSync } from '../app/workspace-sync.ts';
import { attentionTitle } from '../lib/save-status-words.ts';
import type { CommandPalette } from './command-palette.tsx';
import type { ShortcutsDialog } from './shortcuts.tsx';
import { createModuleLoad } from '../lib/module-load.ts';
import {
  formatPaletteActions,
  type ActionIconName,
  type PaletteAction,
} from '../lib/palette-items.ts';
import { FilesProvider } from './files.tsx';
import { useFiles } from './files-context.ts';
import { useNoteOrder } from './use-note-order.ts';
import { useOpenFolders, type OpenFoldersControl } from './use-open-folders.ts';
import {
  expandedFolders,
  folderExpansion,
  folderExpansionLabels,
} from '../lib/folder-expansion.ts';
import { noteOrderLabel, noteOrders } from '../lib/note-order.ts';
import {
  MoveItemsDialog,
  NewFolderDialog,
} from '../features/folders/folders.tsx';
import { useCreateNote } from '../features/notes/new-note.tsx';
import { DailyNotesProvider } from '../features/daily-notes/daily-notes.tsx';
import { today } from '../features/daily-notes/account-day.ts';
import { useDailyNotes } from '../features/daily-notes/daily-notes-context.ts';

import { daysWithNotes } from '../lib/daily-note.ts';
import { track, viewChanged, viewOfPath } from '../lib/product-analytics.ts';
import { TemplatesProvider } from '../features/templates/templates.tsx';
import { useTemplates } from '../features/templates/templates-context.ts';
import { templatePalettePick } from '../lib/templates.ts';
import { SidebarCalendar } from '../features/daily-notes/calendar-entry.tsx';
import { useNow } from './now.ts';
import { dailyNoteDate, type PublicationScope } from '@tidynotebook/core';
import { PublishDialog } from '../features/publishing/publish-dialog-entry.tsx';
import { publishedLinksTitle } from '../features/publishing/published-links-title.ts';
import { accountsTitle } from '../lib/accounts.ts';
import { NoteActionsScope } from '../features/editor/note-actions.tsx';
import { useNoteActions } from '../features/editor/note-actions-context.ts';
import { ancestorFolders, buildNoteTree } from '../lib/note-list.ts';
import type { DragItem } from '../lib/folder-moves.ts';
import {
  drawerCalendarClassName,
  drawerClassName,
  drawerTreeClassName,
} from './drawer.ts';
import { FrameSeparator } from './frame-separator.tsx';
import { useFrameSize } from './use-frame-size.ts';
import {
  sideBand,
  sidePanelShown,
  taskListMinimum,
  toggleSidePanel,
} from './frame-size.ts';
import { useTreeDrag } from './tree-drag.ts';
import type {
  CreatedFolderReveal,
  CreatedFolderRevealOwner,
  CreateFolderReveal,
} from '../features/folders/created-folder-reveal.ts';
import {
  rowSpacerClassName,
  treeDisclosureSlotClassName,
  treeListClassName,
  treeMessageClassName,
  treeRowClassName,
  treeRowNameClassName,
} from '../lib/tree-row.ts';
import { moveNoteToTrashPaletteLabel, noteTrashRow } from '../lib/note-menu.ts';
import { baseNameOf, displayNoteName } from '../lib/note-name.ts';
import { initialOf } from '../lib/initial.ts';
import { workspaceAfterRemoval } from '../lib/workspace-choice.ts';
import {
  knownFolderPaths,
  selectedFolderOrRoot,
  selectionForOpenNote,
} from '../lib/folder-selection.ts';
import { UpdateNotice } from './pwa-notices.tsx';
import { usePersistentStorage } from './use-persistent-storage.ts';
import { NoteSaveScope } from '../features/editor/save-status.tsx';
import {
  useFlushNoteDraft,
  useNoteSaveFact,
} from '../features/editor/note-save-context.ts';
import { useOnline } from '../features/editor/use-online.ts';
import { actionIcon } from './action-icons.tsx';
import {
  HeaderLeafSlot,
  HeaderSlot,
  HeaderSlotProvider,
} from './header-slot.tsx';
import { useHeaderSlot } from './header-slot-context.ts';
import { KeyHint } from './key-hint.tsx';
import { SettingsModalHost } from './settings-modal.tsx';
import { useOpenSettings } from './open-settings.ts';
import { preloadSettings } from './settings-modules.ts';
import { useSignOut } from './sign-out.tsx';
import { syncStateIsQuiet } from '../lib/sync-state.ts';
import type { CalendarMonth } from '../lib/calendar-month.ts';
import {
  breadcrumbKey,
  breadcrumbParts,
  leafOf,
  parentPartOf,
  type BreadcrumbPart,
  type PageTitles,
} from '../lib/breadcrumb.ts';
import { useRoutePage } from './route-page.ts';
import { settingsTitle, settingsValueOf } from '../lib/settings-address.ts';
import { BackLink } from './back-link.tsx';
import { notFoundTitle } from './not-found-title.ts';
import {
  DeleteWorkspaceDialog,
  NewWorkspaceDialog,
  EditWorkspaceDialog,
  RequireCurrentWorkspace,
  WorkspaceSwitcher,
} from './workspaces.tsx';
import {
  DeleteNoticeBar,
  DeleteNoticeProvider,
} from '../features/trash/trash.tsx';
import { useViewportFit } from './viewport-fit.ts';
import { TaskMembersProvider } from '../features/tasks/members.tsx';
import { SidebarViewBar } from './sidebar-view-bar.tsx';
import { useSidebarView } from './use-sidebar-view.ts';
import { sidebarViewLabels, type SidebarView } from '../lib/sidebar-view.ts';

/** The name of the screen that lists every note of the workspace. */
/**
 * The list of shortcuts comes from the editor package, which loads the
 * editor engine, so the dialog loads when it opens and the first screen reads
 * no editor code (record 0177). A dialog that does not arrive is stated in
 * place, and the screen stays.
 */
const loadCommandPalette = createModuleLoad(
  async () => (await import('./command-palette.tsx')).CommandPalette,
);

const loadShortcutsDialog = createModuleLoad(
  async () => (await import('./shortcuts.tsx')).ShortcutsDialog,
);

/** What the frame states when the dialog of the shortcuts did not load. */
const shortcutsLoadFailure =
  'The list of keyboard shortcuts did not load. Check the connection, then try again.';

const allNotesTitle = 'All notes';

/** The name of the screen that holds the notes a person deleted. */
const TaskNavigation = lazy(async () => ({
  default: (await import('../features/tasks/navigation.tsx')).TaskNavigation,
}));
const NoteTree = lazy(async () => ({
  default: (await import('./tree.tsx')).NoteTree,
}));
const SidebarStatus = lazy(async () => ({
  default: (await import('./sidebar-status.tsx')).SidebarStatus,
}));
const TrialNotice = lazy(async () => ({
  default: (await import('../features/accounts/trial-notice.tsx')).TrialNotice,
}));
const trashTitle = 'Trash';

/**
 * The word of each page of the frame that names no note.
 *
 * Each word comes from the screen that owns it, and the route table names
 * which page is open (record 0091).
 */
const pageTitles: PageTitles = {
  tasks: 'Tasks',
  notes: allNotesTitle,
  trash: trashTitle,
  published: publishedLinksTitle,
  accounts: accountsTitle,
  attention: attentionTitle,
  settings: settingsTitle,
  'not-found': notFoundTitle,
};

/** The key line that shows or hides the sidebar, as the table writes it. */
const sidebarKeys = 'Cmd or Ctrl + \\';
const sidePanelKeys = 'Cmd or Ctrl + Shift + \\';
/** The longest time between the two taps of a double tap on iOS. */
const secondTapMs = 350;

/** The key line that opens the command palette. */
const paletteKeys = 'Cmd or Ctrl + P';

/** The key line that opens the shortcut list. */
const shortcutsKeys = 'Cmd or Ctrl + /';

/**
 * Where the person is, as one line of the header.
 *
 * The workspace, then the folders of the open note, then the name of the note
 * or the page (decision 0064). Every part but the last one is a link, and the
 * last one is the name of the route, so it is the one part that never moves
 * anywhere. `lib/breadcrumb.ts` decides which parts a route yields.
 *
 * Below the medium width only the last part stays. A phone header holds the
 * drawer toggle, the actions of the route and the account, and the whole
 * path of a note does not fit beside them.
 *
 * The last part is a slot. A route that writes that part itself, such as the
 * note route with its name field, claims it through `HeaderLeafSlot` and the
 * word below is not drawn (decision 0069).
 */
function Breadcrumb({
  parts,
  onSelectFolder,
}: {
  readonly parts: readonly BreadcrumbPart[];
  readonly onSelectFolder: (folder: string) => void;
}): ReactNode {
  const { leafFilled } = useHeaderSlot();
  return (
    <nav className="min-w-0 flex-1" aria-label="Where you are">
      <Inline
        gap={1}
        pad={0}
        align="center"
        as="ol"
        className="min-w-0 list-none text-body"
      >
        {parts.map((part, index) =>
          part.to === null ? (
            <Inline
              gap={1}
              align="center"
              as="li"
              className="min-w-0 flex-1"
              key={breadcrumbKey(part, index)}
            >
              {index === 0 ? null : (
                <span className="text-muted max-md:hidden" aria-hidden="true">
                  /
                </span>
              )}
              {leafFilled ? null : (
                <span className="truncate text-label text-strong">
                  {part.label}
                </span>
              )}
              <HeaderLeafSlot className="flex min-w-0 flex-1 items-center empty:hidden" />
            </Inline>
          ) : (
            // A separator stands between two parts and never after the
            // last one, which a page that is not the note ends on
            // (record 0139).
            <Inline
              gap={1}
              align="center"
              as="li"
              className={
                index === parts.length - 1
                  ? 'min-w-0 flex-1'
                  : 'shrink-0 max-md:hidden'
              }
              key={breadcrumbKey(part, index)}
            >
              {index === 0 ? null : (
                <span className="text-muted max-md:hidden" aria-hidden="true">
                  /
                </span>
              )}
              <Link
                className={`${index === parts.length - 1 ? 'max-w-full' : 'max-w-32'} inline-flex items-center coarse:h-touch-target coarse:min-w-touch-target rounded-md text-muted no-underline hover:text-strong ${transitionSurface} ${focusOutline}`}
                to={part.to}
                onClick={() => {
                  if (part.folder !== null) onSelectFolder(part.folder);
                }}
              >
                <span className="truncate" data-tooltip={part.label}>
                  {part.label}
                </span>
              </Link>
            </Inline>
          ),
        )}
      </Inline>
    </nav>
  );
}

/** Owns the one creation intent until this tree finishes or cancels it. */
function useFolderCreation(
  owner: CreatedFolderRevealOwner,
  addEmptyFolder: (folder: string) => void,
  openFolder: (folder: string) => void,
  selectFolder: (folder: string) => void,
) {
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  const latest = useRef<CreatedFolderReveal | null>(null);
  const [request, setRequest] = useState<CreatedFolderReveal | null>(null);
  const clear = useCallback((done: CreatedFolderReveal): void => {
    if (latest.current !== done) return;
    latest.current = null;
    done.cancel();
    setRequest((current) => (current === done ? null : current));
  }, []);
  useLayoutEffect(() => {
    const previous = latest.current;
    if (previous !== null && previous.owner !== owner) clear(previous);
  }, [owner, clear]);
  const isCurrent = useCallback(
    (candidate: CreatedFolderReveal): boolean =>
      currentOwner.current === owner &&
      candidate.owner === owner &&
      latest.current === candidate,
    [owner],
  );
  const finish = useCallback(
    (done: CreatedFolderReveal): void => {
      if (done.owner === owner) clear(done);
    },
    [owner, clear],
  );
  const cancel = useCallback(
    (event?: Event): void => {
      const pending = latest.current;
      if (pending?.owner !== owner) return;
      if (event) pending.manual(event);
      else clear(pending);
    },
    [owner, clear],
  );
  const reveal = useCallback(
    (folder: string, createReveal: CreateFolderReveal): void => {
      for (const above of ancestorFolders(folder)) openFolder(above);
      selectFolder(folder);
      openFolder(folder);
      if (currentOwner.current !== owner || owner.accountId === null) return;
      latest.current?.cancel();
      const next = createReveal(owner, folder, finish);
      latest.current = next;
      setRequest(next);
    },
    [owner, openFolder, selectFolder, finish],
  );
  const onCreated = (
    folder: string,
    createReveal: CreateFolderReveal,
  ): void => {
    addEmptyFolder(folder);
    reveal(folder, createReveal);
  };
  return {
    request: request?.owner === owner ? request : null,
    isCurrent,
    finish,
    cancel,
    onCreated,
    reveal,
  };
}

/**
 * The sidebar: a column of rows on the chrome plane.
 *
 * The switcher, then the row of tree actions, then the tree, then the footer
 * rows (decisions 0064, 0069 and 0093). No row of it is a filled button: the
 * one action of a screen lives in the screen (decision 0062).
 */
function Sidebar({
  workspaceId,
  view,
  selectedFolder,
  folderCreation,
  folders,
  knownFolders,
  newNoteProblem,
  onSelectFolder,
  onNavigate,
  onNewFolderIn,
  onPublish,
  onMove,
  onNewNoteIn,
  onNewWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  onClose,
}: {
  readonly workspaceId: string;
  /** What the panel shows, which the view bar chose (record 0105). */
  readonly view: SidebarView;
  readonly selectedFolder: string;
  readonly folderCreation: ReturnType<typeof useFolderCreation>;
  readonly folders: OpenFoldersControl;
  /** Every folder the tree shows, which Expand all folders opens. */
  readonly knownFolders: readonly string[];
  /** Why the last New note did not happen, when one did not. */
  readonly newNoteProblem: string | null;
  readonly onSelectFolder: (folder: string) => void;
  readonly onNavigate: () => void;
  readonly onNewFolderIn: (folder: string) => void;
  /** Opens the Publish dialog of the frame for one note or one folder. */
  readonly onPublish: (scope: PublicationScope) => void;
  /** Opens the Move to folder dialog of the frame for some rows. */
  readonly onMove: (
    items: readonly DragItem[],
    returnFocus: () => void,
  ) => void;
  readonly onNewNoteIn: (folder: string) => void;
  readonly onNewWorkspace: () => void;
  readonly onRenameWorkspace: () => void;
  readonly onDeleteWorkspace: () => void;
  readonly onClose: () => void;
}): ReactNode {
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  const params = useParams();
  const location = useLocation();
  const fileId = typeof params.fileId === 'string' ? params.fileId : null;
  const session = useSession();
  const store = useLocalStore();
  const files = useFiles();
  const { openFolders, openFolder, setOpenFolders } = folders;
  const noteOrder = useNoteOrder();
  const expansion = folderExpansion(openFolders, knownFolders);
  const drag = useTreeDrag({
    store: store.store,
    accountId: session.account?.accountId ?? null,
    workspaceId,
    area: files,
    emptyFolders: files.emptyFolders,
    moveEmptyFolders: files.moveEmptyFolders,
    openFolder,
  });
  const tree = useMemo(
    () => buildNoteTree(files.notes, files.emptyFolders, noteOrder.order),
    [files.notes, files.emptyFolders, noteOrder.order],
  );
  const openNotePath =
    fileId === null
      ? null
      : (files.notes.find((note) => note.fileId === fileId)?.path ?? null);
  const daily = useDailyNotes();
  // The layout of the member names the daily notes (record 0101). Until the
  // settings arrive no note is the note of a date, so no day is marked.
  const layout =
    daily.settings.status === 'ready' ? daily.settings.settings : null;
  const markedDays = useCallback(
    (month: CalendarMonth): ReadonlySet<number> =>
      layout === null ? new Set() : daysWithNotes(files.notes, month, layout),
    [files.notes, layout],
  );

  const treeScroll = useRef<HTMLDivElement>(null);
  const followedNote = useRef<{
    workspaceId: string;
    path: string | null;
  } | null>(null);
  const savedAnchor = useRef<{
    readonly workspaceId: string;
    readonly fileId: string;
    readonly anchor: SidebarScrollAnchor;
  } | null>(null);
  const takeSidebarAnchor = useCallback(() => {
    const saved = savedAnchor.current;
    savedAnchor.current = null;
    return saved?.workspaceId === workspaceId && saved.fileId === fileId
      ? saved.anchor
      : null;
  }, [workspaceId, fileId]);
  useLayoutEffect(() => {
    if (
      followedNote.current?.workspaceId === workspaceId &&
      followedNote.current.path === openNotePath
    )
      return;
    followedNote.current = { workspaceId, path: openNotePath };
    savedAnchor.current = null;
    if (openNotePath === null || fileId === null) return;
    const closed = ancestorFolders(openNotePath).filter(
      (folder) => !openFolders.has(folder),
    );
    if (closed.length === 0) return;
    // Keep the last visible row in place when the open note still fits.
    const scroller = treeScroll.current;
    const anchor = scroller === null ? null : captureSidebarAnchor(scroller);
    if (anchor !== null) savedAnchor.current = { workspaceId, fileId, anchor };
    for (const folder of closed) openFolder(folder);
  }, [workspaceId, fileId, openNotePath, openFolders, openFolder]);
  const notesPath = `/w/${workspaceId}`;
  const overflowActions = useRef<HTMLDivElement | null>(null);
  const [sortAnchor, setSortAnchor] = useState<MenuAnchor | null>(null);
  const sortItems = noteOrders.map((order) => ({
    id: order,
    ...noteOrderLabel(order),
    selected: order === noteOrder.order,
    onSelect: () => noteOrder.setOrder(order),
  }));
  const expand = () => setOpenFolders(expandedFolders(expansion, knownFolders));

  const actionLayout = useToolbarOverflow(5);
  const fixedTop = useRef<HTMLDivElement>(null),
    fixedBottom = useRef<HTMLDivElement>(null);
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
            onClick={onClose}
          />
        </PanelHeader>
        <WorkspaceSwitcher
          workspaceId={workspaceId}
          onNavigate={onClose}
          onCreate={onNewWorkspace}
          onRename={onRenameWorkspace}
          onDelete={onDeleteWorkspace}
        />
        {view === 'notes' ? (
          <>
            <div ref={actionLayout.ref} className="ui-drawer-actions">
              <Toolbar className="ui-drawer-actions-row ui-sidebar-actions">
                {readOnly ? null : (
                  <>
                    <IconButton
                      size="toolbar"
                      variant="ghost"

                      className="ui-sidebar-action"
                      label={
                        selectedFolder === ''
                          ? 'New note'
                          : `New note in ${selectedFolder}`
                      }
                      tooltip="New note"
                      glyph={actionIcon('new-note')}
                      onClick={() => onNewNoteIn(selectedFolder)}
                    />
                    <IconButton
                      size="toolbar"
                      variant="ghost"

                      className="ui-sidebar-action"
                      onPointerEnter={() => {
                        void NewFolderDialog.preload();
                      }}
                      onFocus={() => {
                        void NewFolderDialog.preload();
                      }}
                      label="New folder"
                      tooltip="New folder"
                      glyph={actionIcon('new-folder')}
                      onClick={() => onNewFolderIn('')}
                    />
                  </>
                )}
                <div className={actionLayout.compact ? 'hidden' : 'contents'}>
                  <Menu
                    label="Sort notes"
                    tooltip="Sort notes"
                    trigger="toolbar"
                    icon={actionIcon('sort')}
                    triggerClassName="ui-sidebar-action"
                    align="start"
                    items={sortItems}
                  />
                  <IconButton
                    size="toolbar"
                    variant="ghost"

                    className="ui-sidebar-action"
                    label={folderExpansionLabels[expansion]}
                    tooltip={folderExpansionLabels[expansion]}
                    glyph={actionIcon(
                      expansion === 'expand' ? 'expand-all' : 'collapse-all',
                    )}
                    disabled={knownFolders.length === 0}
                    onClick={expand}
                  />
                </div>
                <div
                  ref={overflowActions}
                  className={actionLayout.compact ? 'contents' : 'hidden'}
                >
                  <Menu
                    label="More drawer actions"
                    trigger="toolbar"
                    icon={<MoreIcon />}
                    triggerClassName="ui-sidebar-action"
                    items={[
                      {
                        id: 'sort',
                        label: 'Sort notes',
                        icon: actionIcon('sort'),
                        onSelect: () => {
                          const trigger =
                            overflowActions.current?.querySelector('button');
                          if (trigger)
                            setSortAnchor(trigger.getBoundingClientRect());
                        },
                      },
                      {
                        id: 'expansion',
                        label: folderExpansionLabels[expansion],
                        icon: actionIcon(
                          expansion === 'expand'
                            ? 'expand-all'
                            : 'collapse-all',
                        ),
                        disabled: knownFolders.length === 0,
                        onSelect: expand,
                      },
                    ]}
                  />
                </div>
                {sortAnchor === null ? null : (
                  <AnchoredMenu
                    label="Sort notes"
                    items={sortItems}
                    anchor={sortAnchor}
                    onClose={(restore) => {
                      setSortAnchor(null);
                      if (restore)
                        overflowActions.current
                          ?.querySelector('button')
                          ?.focus();
                    }}
                  />
                )}
              </Toolbar>
              {newNoteProblem === null ? null : (
                <p
                  className="ui-sidebar-message text-secondary text-danger"
                  role="alert"
                >
                  {newNoteProblem}
                </p>
              )}
            </div>
          </>
        ) : null}
      </Region>
      <Region
        scroll="y"
        edge="both"
        pad={{ fine: 2, coarse: 3 }}
        className={drawerTreeClassName}
        elementRef={treeScroll}
        above={fixedTop}
        below={fixedBottom}
      >
        {view === 'notes' ? (
          <>
            <Stack
              as="section"
              gap={0.5}
              pad={0}
              className="ui-sidebar-tree-items"
              aria-label="Folders"
            >
              <ListRow
                as="div"
                density="tree"
                ownsTouchTarget
                className={treeRowClassName({
                  wrapOnPhone: true,
                  ownsTouchTarget: true,
                  open: location.pathname === notesPath,
                  selected: location.pathname === notesPath,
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
                {/*
              The root of the tree is a link and not a button, because the
              workspace screen is the list of all notes and this row names it.
              It looked inert before: it set the parent of the next create
              action and took a drop, and neither of those moves the screen, so
              the one row named `All notes` never opened the screen named
              `All notes`. It still does both of those, and the selection
              follows the note that opens, by record 0034.
            */}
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
                    aria-current={
                      location.pathname === notesPath ? 'page' : undefined
                    }
                    onClick={() => {
                      onSelectFolder('');
                      onNavigate();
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
                          onSelect: () => onNewNoteIn(''),
                        },
                        {
                          id: 'new-folder',
                          label: 'New folder',
                          onSelect: () => onNewFolderIn(''),
                        },
                      ]}
                    />
                  </IconSlot>
                )}
              </ListRow>
              {files.loading ? (
                <div className="ui-sidebar-message">
                  <LoadingState shape="list" rows={4} label="Loading notes" />
                </div>
              ) : tree.length === 0 ? (
                <p className="ui-sidebar-message text-secondary text-muted">
                  {files.listUnavailable
                    ? 'The note list did not load.'
                    : 'No notes yet.'}
                </p>
              ) : (
                <Stack gap={0.5} pad={0} className={treeListClassName}>
                  <Suspense
                    fallback={
                      <LoadingState
                        shape="list"
                        rows={4}
                        label="Loading notes"
                      />
                    }
                  >
                    <NoteTree
                      workspaceId={workspaceId}
                      nodes={tree}
                      knownFolders={knownFolders}
                      activeFileId={fileId}
                      takeSidebarAnchor={takeSidebarAnchor}
                      selectedFolder={selectedFolder}
                      folderReveal={folderCreation}
                      folders={folders}
                      drag={drag}
                      onSelectFolder={onSelectFolder}
                      onNavigate={onNavigate}
                      onNewNoteIn={onNewNoteIn}
                      onNewFolderIn={onNewFolderIn}
                      onPublish={onPublish}
                      onMove={onMove}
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
            {drag.problem === null ? null : (
              <p className={treeMessageClassName('problem')} role="alert">
                {drag.problem}
              </p>
            )}
          </>
        ) : view === 'tasks' ? (
          <Suspense
            fallback={
              <LoadingState shape="list" rows={6} label="Loading task lists" />
            }
          >
            <TaskNavigation workspaceId={workspaceId} onNavigate={onNavigate} />
          </Suspense>
        ) : (
          <div className={drawerCalendarClassName}>
            <Suspense
              fallback={
                <LoadingState shape="list" rows={3} label="Loading calendar" />
              }
            >
              <TodayCalendar
                zone={session.account?.preferences.tasks?.timeZone}
                openNoteDate={
                  openNotePath === null || layout === null
                    ? null
                    : dailyNoteDate(openNotePath, layout)
                }
                daysWithNotes={markedDays}
                onOpen={daily.open}
              />
            </Suspense>
            {daily.openProblem === null ? null : (
              <p
                className="ui-sidebar-message text-secondary text-danger"
                role="alert"
              >
                {daily.openProblem}
              </p>
            )}
          </div>
        )}
      </Region>
      <Suspense fallback={null}>
        <SidebarStatus workspaceId={workspaceId} footerRef={fixedBottom} />
      </Suspense>
      <div aria-hidden="true" className="h-0 shrink-0 coarse:h-safe" />
    </Panel>
  );
}

/** The application frame. */

/** The sidebar calendar, with a today that follows the clock past midnight. */
function TodayCalendar({
  zone,
  ...props
}: Omit<ComponentProps<typeof SidebarCalendar>, 'today'> & {
  readonly zone: string | null | undefined;
}): ReactNode {
  useNow(60_000);
  return <SidebarCalendar {...props} today={today(zone)} />;
}

export function Shell(): ReactNode {
  const params = useParams();
  const workspaceId =
    typeof params.workspaceId === 'string' ? params.workspaceId : '';
  // NoteSaveScope and NoteActionsScope wrap the frame, not sit inside it, so
  // the frame reads what the open note screen registers. The screen mounts in
  // the Outlet below the frame and writes into these scopes; the frame reads
  // them to build the command palette and to time the persistence prompt.
  // HeaderSlotProvider wraps both the header and the routes under it, so the
  // actions a route places reach the one slot of the frame (record 0064).
  return (
    <RequireCurrentWorkspace workspaceId={workspaceId}>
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
    </RequireCurrentWorkspace>
  );
}

/** The frame of one open notes area. */
function ShellFrame({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams();
  const framePage = useRoutePage();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const openSettings = useOpenSettings();
  const signOut = useSignOut(workspaceId);
  const searchButton = useRef<HTMLButtonElement | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteView, setPaletteView] = useState<{
    readonly view: typeof CommandPalette;
  } | null>(null);
  const [paletteFailed, setPaletteFailed] = useState(false);
  const paletteOwner = useRef<object | null>(null);
  useEffect(() => {
    viewChanged(
      settingsValueOf(location.search) === null
        ? viewOfPath(location.pathname)
        : 'settings',
    );
  }, [location.pathname, location.search]);
  useEffect(() => {
    const owner = {};
    paletteOwner.current = owner;
    return () => {
      paletteOwner.current = null;
    };
  }, [workspaceId]);
  /** Load the palette on demand and open it only if the same shell still owns the request. */
  const openPalette = useCallback((): void => {
    const owner = paletteOwner.current;
    setPaletteFailed(false);
    void loadCommandPalette().then((loaded) => {
      if (owner === null || paletteOwner.current !== owner) return;
      if (!loaded.ok) {
        setPaletteFailed(true);
        return;
      }
      setPaletteView({ view: loaded.value });
      setPaletteOpen(true);
      track('ui.view_changed', { view: 'search' });
    });
  }, []);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shortcutsDialog, setShortcutsDialog] = useState<{
    readonly view: typeof ShortcutsDialog;
  } | null>(null);
  const [shortcutsFailed, setShortcutsFailed] = useState(false);
  const openShortcuts = useCallback((): void => {
    setShortcutsFailed(false);
    void loadShortcutsDialog().then((loaded) => {
      if (!loaded.ok) {
        setShortcutsFailed(true);
        return;
      }
      setShortcutsDialog({ view: loaded.value });
      setShortcutsOpen(true);
    });
  }, []);
  // The parent of the folder the dialog will make, or `null` while it is
  // closed. It is a path and not a flag, so a folder row can name a parent
  // that is not the selected one.
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  // The note or the folder that the publish dialog opens, or `null` while
  // it is closed.
  const [publishScope, setPublishScope] = useState<PublicationScope | null>(
    null,
  );
  // The rows that the Move to folder dialog moves, and how the tree takes the
  // focus back when it closes, or `null` while it is closed (record 0164).
  const [moveItems, setMoveItems] = useState<{
    readonly items: readonly DragItem[];
    readonly returnFocus: () => void;
  } | null>(null);
  // Which workspace dialog is open, or `null` for none. The frame owns these
  // and not the sidebar: the sidebar is transformed so it slides, and a
  // transform makes its box the containing block of a `position: fixed` child,
  // which would trap a dialog inside the width of the sidebar.
  const [workspaceDialog, setWorkspaceDialog] = useState<
    'create' | 'rename' | 'delete' | null
  >(null);
  const [selectedFolder, setSelectedFolder] = useState('');
  useEffect(() => {
    setSelectedFolder('');
  }, [workspaceId]);
  const geometry = useFrameSize();
  const [sideTarget, setSideTarget] = useState<HTMLDivElement | null>(null);
  const [sideAvailable, setSideAvailable] = useState(false);
  useLayoutEffect(() => {
    if (!sideTarget) return;
    const update = () => setSideAvailable(sideTarget.childElementCount > 0);
    update();
    const observer = new MutationObserver(update);
    observer.observe(sideTarget, { childList: true });
    return () => observer.disconnect();
  }, [sideTarget]);
  const sideButton = useRef<HTMLButtonElement>(null);
  const sideOpener = useRef<HTMLElement | null>(null);
  const sideCloseButton = useRef<HTMLButtonElement>(null);
  const focusSideOnOpen = useRef(false);
  const sideFocusField = useRef<string | null>(null);
  const [sideFocusRequest, requestSideFocus] = useState(0);
  const band = sideBand(
    geometry.bounds.frame,
    framePage === 'tasks' ? taskListMinimum : geometry.bounds.measure,
    geometry.left.saved.width,
    geometry.right.saved.width,
    geometry.drawer || geometry.left.saved.collapsed,
    geometry.drawer,
  );
  const overlay = band === 'sheet';
  // A task list keeps an open panel while a person selects other tasks in it,
  // also a task of another workspace.
  const sideScreen =
    framePage === 'tasks' ? 'tasks/' + (params.list ?? '') : location.pathname;
  const [sideOpenedOn, setSideOpenedOn] = useState<string | null>(null);
  const sideOpenedHere = sideOpenedOn === sideScreen;
  const sideControls = sideAvailable;
  const sideVisible =
    sideControls &&
    sidePanelShown(band, geometry.right.size, sideOpenedOn === sideScreen);
  const sheetOpen = overlay && sideVisible;
  // In the medium band the left sidebar steps aside while the panel is open,
  // and comes back as it was when the panel closes.
  const leftStepsAside =
    band === 'medium' &&
    sideVisible &&
    !geometry.drawer &&
    !geometry.left.size.collapsed;
  const displayedSidebar = leftStepsAside
    ? { ...geometry.left.size, collapsed: true }
    : geometry.left.size;
  useLayoutEffect(() => {
    setSideOpenedOn(null);
    sideOpener.current = null;
    focusSideOnOpen.current = false;
  }, [band]);
  const commitRight = geometry.right.commit;
  /** Gives the focus back once the page behind the sheet is no longer inert. */
  const returnSideFocus = useCallback(() => {
    const opener = sideOpener.current;
    sideOpener.current = null;
    window.requestAnimationFrame(() =>
      (opener?.isConnected ? opener : sideButton.current)?.focus(),
    );
  }, []);
  const toggleSide = useCallback(
    (opener?: HTMLElement | null) => {
      const next = toggleSidePanel(band, geometry.right.size, sideOpenedHere);
      focusSideOnOpen.current = overlay && !sideVisible;
      if (focusSideOnOpen.current) {
        const active = opener ?? document.activeElement;
        sideOpener.current =
          active instanceof HTMLElement && active !== document.body
            ? active
            : sideButton.current;
        requestSideFocus((count) => count + 1);
      }
      if (next.store) commitRight(next.store);
      else setSideOpenedOn(next.openedHere ? sideScreen : null);
      if (overlay && sideVisible) returnSideFocus();
    },
    [
      band,
      geometry.right.size,
      sideOpenedHere,
      overlay,
      sideVisible,
      commitRight,
      sideScreen,
      returnSideFocus,
    ],
  );
  const openSide = useCallback(
    (opener: HTMLElement, field?: string) => {
      sideOpener.current = opener;
      sideFocusField.current = overlay ? null : (field ?? null);
      focusSideOnOpen.current = true;
      requestSideFocus((count) => count + 1);
      if (band === 'wide') {
        if (geometry.right.size.collapsed)
          commitRight({ ...geometry.right.size, collapsed: false });
      } else setSideOpenedOn(sideScreen);
    },
    [band, overlay, geometry.right.size, commitRight, sideScreen],
  );
  const closeSheet = useCallback(() => {
    sideOpener.current = null;
    focusSideOnOpen.current = false;
    setSideOpenedOn(null);
  }, []);
  const sideContext = useMemo(
    () => ({
      element: sideTarget,
      overlay,
      drawer: geometry.drawer,
      visible: sideVisible,
      open: openSide,
      closeSheet,
    }),
    [sideTarget, overlay, geometry.drawer, sideVisible, openSide, closeSheet],
  );
  const closeOverlay = useCallback(() => {
    setSideOpenedOn(null);
    returnSideFocus();
  }, [returnSideFocus]);
  // Back clears the selected task, so it closes the sheet of that task.
  const sheetTask = useRef(params.taskId);
  useLayoutEffect(() => {
    const before = sheetTask.current;
    sheetTask.current = params.taskId;
    if (sheetOpen && before && !params.taskId) closeOverlay();
  }, [sheetOpen, params.taskId, closeOverlay]);
  // The sheet stays mounted while it is closed and can keep the scroll
  // position of another task.
  const sheetOpenedAt = useRef(0);
  useLayoutEffect(() => {
    if (!sheetOpen) return;
    sheetOpenedAt.current = performance.now();
    if (sideTarget) sideTarget.scrollTop = 0;
  }, [sheetOpen, sideTarget]);
  // The first tap of a double tap opens the sheet. The second one then falls
  // on the sheet or its scrim, and must not act there.
  const dropSecondTap = (event: ReactMouseEvent) => {
    if (
      !sheetOpen ||
      event.detail === 0 ||
      event.timeStamp - sheetOpenedAt.current > secondTapMs
    )
      return;
    event.preventDefault();
    event.stopPropagation();
  };
  useEffect(() => {
    if (!sideVisible || !focusSideOnOpen.current) return;
    focusSideOnOpen.current = false;
    const field = sideFocusField.current;
    sideFocusField.current = null;
    // The panel content can mount a few frames after it shows, such as the
    // details of a task that the same press selected.
    const focusable =
      'button:not(:disabled), a[href], input:not(:disabled), select, textarea, [tabindex="0"]';
    let frames = 0;
    let request = 0;
    const place = () => {
      const named = field ? document.getElementById(field) : null;
      const target =
        (named?.matches(focusable)
          ? named
          : named?.querySelector<HTMLElement>(focusable)) ??
        (field && frames < 30
          ? null
          : overlay
            ? sideCloseButton.current
            : sideTarget?.querySelector<HTMLElement>(focusable));
      if (target) target.focus();
      else if (frames++ < 30) request = window.requestAnimationFrame(place);
    };
    request = window.requestAnimationFrame(place);
    return () => window.cancelAnimationFrame(request);
  }, [sideVisible, sideFocusRequest, overlay, sideTarget]);
  useEffect(() => {
    if (!sheetOpen) return;
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) closeOverlay();
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [sheetOpen, closeOverlay]);
  const {
    phoneButton: menuButtonRef,
    desktopButton: desktopMenuButtonRef,
    panel: sidebarRef,
    scrim: drawerScrimRef,
    rememberOpener,
    modal: navigationModal,
    usesDrawer,
  } = useNavigationDrawer(drawerOpen, setDrawerOpen, geometry.drawer);
  /** Collapses or shows the sidebar. Settings is a modal, so no page hides it. */
  const toggleLeft = geometry.left.toggle;
  const toggleSidebar = useCallback(() => {
    if (geometry.drawer) {
      if (!drawerOpen) rememberOpener();
      setDrawerOpen((open) => !open);
    } else if (leftStepsAside) setSideOpenedOn(null);
    else toggleLeft();
  }, [geometry.drawer, toggleLeft, drawerOpen, rememberOpener, leftStepsAside]);
  const [storedView, setSidebarView] = useSidebarView();
  const sidebarView =
    framePage === 'tasks' && storedView !== 'calendar'
      ? 'tasks'
      : storedView === 'tasks' && framePage !== 'tasks'
        ? 'notes'
        : storedView;
  // The frame is the visible part of the screen, so iOS cannot scroll it
  // away under an open keyboard.
  useViewportFit();
  // The frame owns the open folders of the tree, because the New folder
  // dialog sits here and has to show the folder it made.
  const folders = useOpenFolders(workspaceId);
  const session = useSession();
  const accountZone = session.account?.preferences.tasks?.timeZone;
  const store = useLocalStore();
  const theme = useTheme();
  const files = useFiles();
  const workspace = useWorkspace();
  const accountId = session.account?.accountId ?? null;
  const folderRevealOwner = useMemo(
    () => ({
      accountId,
      workspaceId,
      routeKey: location.key,
      view: sidebarView,
    }),
    [accountId, workspaceId, location.key, sidebarView],
  );
  const folderCreation = useFolderCreation(
    folderRevealOwner,
    files.addEmptyFolder,
    folders.openFolder,
    setSelectedFolder,
  );
  const sync = useWorkspaceSync(store.store, accountId, workspaceId);
  const syncSession = useSyncSession();
  const flushNoteDraft = useFlushNoteDraft();
  const online = useOnline();
  // Work that the server does not have yet: a note made on this device, or a
  // save the server has not accepted. It can go up while the device is
  // online and sync runs, so only then is it not at risk.
  const persistence = usePersistentStorage({
    afterFirstSave: useSavedOnce(),
    unsentWork: files.notes.some((note) => note.localOnly || note.unsent),
    sending: online && syncStateIsQuiet(sync.state),
  });
  const newNote = useCreateNote(store.store, accountId, workspaceId);
  const daily = useDailyNotes();
  const templates = useTemplates();
  const noteActions = useNoteActions();
  // Every folder the tree can show: the ones the note paths imply and the
  // ones that hold no note yet.
  const allFolders = useMemo(
    () =>
      knownFolderPaths(
        files.notes.map((note) => note.path),
        files.emptyFolders,
      ),
    [files.notes, files.emptyFolders],
  );

  // The note the screen shows right now, so a create action puts its result
  // next to it. The path and not the identifier, because a note that moves to
  // another folder moves the create parent with it.
  const openNotePath = useMemo(() => {
    const fileId = typeof params.fileId === 'string' ? params.fileId : null;
    if (fileId === null) return null;
    return files.notes.find((note) => note.fileId === fileId)?.path ?? null;
  }, [params.fileId, files.notes]);

  // Opening a note selects the folder of that note (record 0034). The rule
  // runs on the address of the screen and not only on the path value, because
  // a person who selects another folder and then opens the same note again
  // has opened a note: that act moves the selection back to its folder.
  const openedAt = location.key;
  useEffect(() => {
    setSelectedFolder((selected) =>
      selectionForOpenNote(selected, openNotePath),
    );
  }, [openNotePath, openedAt]);

  // A folder that left the tree cannot be a parent. The list of an area that
  // has not answered yet holds nothing, so the check waits for the answer:
  // without that wait every background refresh would send the selection of
  // the person back to the top.
  useEffect(() => {
    if (files.loading) return;
    setSelectedFolder((selected) => selectedFolderOrRoot(selected, allFolders));
  }, [allFolders, files.loading]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  const navigationState: unknown = location.state;
  const folderToReveal =
    framePage === 'notes' &&
    typeof navigationState === 'object' &&
    navigationState !== null &&
    'revealFolder' in navigationState &&
    typeof navigationState.revealFolder === 'string'
      ? navigationState.revealFolder
      : null;
  const revealFolder = folderCreation.reveal;
  const revealedFolderAt = useRef<string | null>(null);
  useEffect(() => {
    if (
      folderToReveal === null ||
      revealedFolderAt.current === location.key ||
      !allFolders.includes(folderToReveal)
    )
      return;
    if (sidebarView !== 'notes') {
      setSidebarView('notes');
      return;
    }
    let current = true;
    void import('../features/folders/created-folder-reveal.ts')
      .then(({ createFolderReveal }) => {
        if (!current) return;
        revealedFolderAt.current = location.key;
        if (geometry.drawer) {
          rememberOpener(menuButtonRef.current);
          setDrawerOpen(true);
        } else if (displayedSidebar.collapsed) toggleLeft();
        revealFolder(folderToReveal, createFolderReveal);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [
    allFolders,
    displayedSidebar.collapsed,
    folderToReveal,
    geometry.drawer,
    location.key,
    menuButtonRef,
    rememberOpener,
    revealFolder,
    setSidebarView,
    sidebarView,
    toggleLeft,
  ]);

  useEffect(() => {
    /** Open the palette with Ctrl or Cmd P or O, and collapse the sidebar with Ctrl or Cmd backslash. */
    const onKeyDown = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase();
      if (!event.metaKey && !event.ctrlKey) return;
      // The modifier goes down before the letter, so the palette code loads
      // while the person reaches for P and the first open does not wait.
      if (key === 'control' || key === 'meta') {
        void loadCommandPalette();
        return;
      }
      if (key === 'p' || key === 'o') {
        event.preventDefault();
        openPalette();
        return;
      }
      if (event.shiftKey && event.code === 'Backslash') {
        event.preventDefault();
        if (sideControls) toggleSide();
        return;
      }
      if (key === '\\') {
        event.preventDefault();
        toggleSidebar();
        return;
      }
      if (key === ',') {
        event.preventDefault();
        // Settings renders inside the app, which a portalled dialog makes inert.
        if (
          document.querySelector('body > [data-notes-dialog-root]:not([inert])')
        )
          return;
        openSettings();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    // Capture this key before the editor can use it to change a code block.
    const onShortcutsKeyDown = (event: KeyboardEvent): void => {
      if (
        event.key !== '/' ||
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey ||
        event.isComposing ||
        document.querySelector('[role="dialog"], dialog[open]') !== null
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) openShortcuts();
    };
    window.addEventListener('keydown', onShortcutsKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keydown', onShortcutsKeyDown, true);
    };
  }, [
    toggleSidebar,
    toggleSide,
    sideControls,
    openPalette,
    openSettings,
    openShortcuts,
  ]);

  const cycleTheme = useCallback((): void => {
    const order = ['system', 'light', 'dark'] as const;
    const at = order.indexOf(theme.choice);
    theme.setChoice(order[(at + 1) % order.length] ?? 'system');
  }, [theme]);

  const themeName =
    theme.choice === 'system'
      ? 'System'
      : theme.choice === 'light'
        ? 'Light'
        : 'Dark';

  // The glyph of the theme states which appearance is in force, so the menu
  // row and the palette row read one name and show one mark.
  const themeIconName: ActionIconName =
    theme.choice === 'system'
      ? 'theme-system'
      : theme.choice === 'light'
        ? 'theme-light'
        : 'theme-dark';

  const phoneMenu = usePhonePicker();
  const hostedPlan = session.account?.hostedPlan;
  const planPortal = useOpenPortal();
  const accountItems: readonly MenuItem[] = [
    ...(hostedPlan === undefined
      ? []
      : [
          {
            id: 'plan-and-billing',
            label: planMenuLabel(hostedPlan.id),
            icon: <FileTextIcon />,
            onSelect: () => openSettings('billing'),
          },
        ]),
    ...(hostedPlan?.canUpgrade && hostedPlan.id === 'free'
      ? [
          {
            id: 'upgrade',
            label: 'Upgrade',
            inlineAction: true,
            disabled: planPortal.busy,
            onSelect: () => {
              void planPortal.open(planActionPath('upgrade'), true);
            },
          },
        ]
      : []),
    {
      id: 'theme',
      label: 'Theme',
      hint: themeName,
      icon: actionIcon(themeIconName),
      onSelect: cycleTheme,
    },
    {
      id: 'settings',
      label: 'Settings',
      onIntent: () => {
        void preloadSettings().catch(() => {});
      },
      hint: <KeyHint keys="Cmd or Ctrl + ," />,
      icon: actionIcon('settings'),
      onSelect: () => {
        openSettings();
      },
    },
    ...(phoneMenu
      ? []
      : [
          {
            id: 'shortcuts',
            label: 'Keyboard shortcuts',
            hint: <KeyHint keys={shortcutsKeys} />,
            icon: actionIcon('keyboard'),
            onSelect: openShortcuts,
          },
        ]),
  ];

  // Sign out is the one row that ends the session, so it sits below the
  // others with space between, which is what a pinned row of a menu is.
  const signOutItem: readonly MenuItem[] = [
    {
      id: 'sign-out',
      label: 'Sign out',
      icon: actionIcon('sign-out'),
      onSelect: signOut.start,
    },
  ];

  // The workspaces of the account, and the one this frame is showing. The
  // dialogs below take both, so they sit at frame level and not in the
  // transformed sidebar.
  const allWorkspaces = useMemo(
    () =>
      workspace.state.status === 'ready' ? workspace.state.workspaces : [],
    [workspace.state],
  );
  const openWorkspace = useMemo(
    () =>
      allWorkspaces.find((entry) => entry.workspaceId === workspaceId) ?? null,
    [allWorkspaces, workspaceId],
  );

  // Every workspace the person can move to from here. The open one is absent,
  // because a row that goes where you already are is noise.
  const otherWorkspaces = useMemo(
    () => allWorkspaces.filter((entry) => entry.workspaceId !== workspaceId),
    [allWorkspaces, workspaceId],
  );

  // The breadcrumb names the way to the page, and the heading of the page
  // names the page (record 0139). The route table names the page, the open
  // note gives its name and its folders, and the page above is a part of its
  // own when the workspace part does not already name it.
  const noteName =
    openNotePath === null ? null : displayNoteName(baseNameOf(openNotePath));
  const routeName = leafOf(framePage, noteName);
  const routeParent = parentPartOf(framePage, {
    workspaceId,
    fileId: typeof params.fileId === 'string' ? params.fileId : null,
    noteName,
    titles: pageTitles,
  });

  // The avatar shows the first letter of the person, so the accessible name
  // holds the whole name: a control whose visible text is one letter has to
  // keep that letter inside its name (WCAG 2.5.3).
  const accountName = session.account?.name ?? session.account?.email ?? '';
  const accountInitial = initialOf(accountName);
  const accountLabel =
    accountName === '' ? 'Account' : `Account: ${accountName}`;

  // The palette reads its actions when it opens, so the rows of the
  // formatting tools follow the caret of the note at that moment. A list
  // that a render built kept the tools of an earlier caret.
  /** Build the palette actions when the palette opens. */
  const paletteActions = useCallback(
    (): readonly PaletteAction[] => [
      ...(openWorkspace?.role === 'viewer'
        ? []
        : [
            {
              id: 'add-task',
              label: 'Add task',
              keywords: 'create new reminder deadline',
              icon: 'new-note' as const,
              run: () => {
                void navigate(
                  '/w/' +
                    workspaceId +
                    '/tasks/' +
                    (params.list ?? 'today') +
                    '?add=1',
                );
              },
            },
            {
              id: 'new-note',
              label:
                selectedFolder === ''
                  ? 'New note'
                  : `New note in ${selectedFolder}`,
              keywords: 'create add',
              icon: 'new-note' as const,
              run: () => newNote.create(selectedFolder),
            },
            {
              id: 'new-folder',
              label:
                selectedFolder === ''
                  ? 'New folder'
                  : `New folder in ${selectedFolder}`,
              keywords: 'create add group',
              icon: 'new-folder' as const,
              run: () => setNewFolderParent(selectedFolder),
            },
            {
              id: 'today',
              label: "Open today's note",
              keywords: 'daily journal day date today',
              icon: 'today' as const,
              run: () => daily.open(today(accountZone)),
            },
          ]),
      ...(sideControls
        ? [
            {
              id: 'toggle-side-region',
              label: 'Show or hide the side panel',
              keywords: 'details outline panel region',
              icon: 'sidebar' as const,
              keys: sidePanelKeys,
              run: toggleSide,
            },
          ]
        : []),
      ...(phoneMenu
        ? []
        : [
            {
              id: 'toggle-sidebar',
              label: 'Show or hide the sidebar',
              keywords: 'sidebar panel collapse expand navigation tree',
              icon: 'sidebar' as const,
              keys: sidebarKeys,
              run: toggleSidebar,
            },
          ]),
      {
        id: 'toggle-theme',
        label: 'Toggle theme',
        keywords: 'dark light system palette',
        icon: themeIconName,
        run: cycleTheme,
      },
      ...(phoneMenu
        ? []
        : [
            {
              id: 'shortcuts',
              label: 'Show keyboard shortcuts',
              keywords: 'keys help',
              keys: shortcutsKeys,
              icon: 'keyboard' as const,
              run: openShortcuts,
            },
          ]),
      ...(noteActions === null
        ? []
        : [
            {
              id: 'history',
              label: 'Open the history of this note',
              keywords: 'versions revisions',
              icon: 'history' as const,
              run: (): void => {
                void navigate(
                  `/w/${workspaceId}/notes/${noteActions.fileId}/history`,
                );
              },
            },
            noteActions.headingLinkAction,
            ...(noteActions.moveToFolder === null
              ? []
              : [
                  {
                    id: 'move-note',
                    label: 'Move this note to a folder',
                    keywords: 'move folder organize relocate',
                    icon: 'move' as const,
                    run: noteActions.moveToFolder,
                  },
                ]),
            ...(noteActions.attachImage === null
              ? []
              : [
                  {
                    id: 'attach-image',
                    label: 'Attach an image to this note',
                    keywords:
                      'insert add embed image picture photo upload file',
                    icon: 'image' as const,
                    run: noteActions.attachImage,
                  },
                ]),
            // The templates of the folder of the member are the second step
            // of this action, in the same palette (record 0149).
            ...(noteActions.insertTemplate === null
              ? []
              : [
                  {
                    id: 'insert-template',
                    label: 'Insert from template',
                    keywords: 'template copy paste fill snippet insert',
                    icon: 'template' as const,
                    pick: templatePalettePick({
                      settings: templates.settings,
                      list: {
                        notes: files.notes,
                        loading: files.loading,
                        complete: files.limitNotice === null,
                      },
                      openFileId: noteActions.fileId,
                      choose: noteActions.insertTemplate,
                      newTemplate: newNote.create,
                    }),
                  },
                ]),
            ...(noteActions.exportMarkdown === null
              ? []
              : [
                  {
                    id: 'export-note',
                    label: 'Export this note as Markdown',
                    keywords: 'export download save file markdown',
                    icon: 'export' as const,
                    run: noteActions.exportMarkdown,
                  },
                ]),
            {
              id: 'print-note',
              label: 'Print note',
              keywords: 'print paper pdf',
              icon: 'print' as const,
              run: noteActions.printNote,
            },
            ...(noteActions.copyMarkdown === null
              ? []
              : [
                  {
                    id: 'copy-note',
                    label: 'Copy this note as Markdown',
                    keywords: 'copy clipboard markdown text whole all source',
                    icon: 'copy-markdown' as const,
                    run: noteActions.copyMarkdown,
                  },
                ]),
            ...(noteActions.publish === null
              ? []
              : [
                  {
                    id: 'publish-note',
                    label: 'Publish this note',
                    keywords: 'publish link share read only reader',
                    icon: 'publish' as const,
                    run: noteActions.publish,
                  },
                ]),
            ...(noteActions.duplicate === null
              ? []
              : [
                  {
                    id: 'duplicate-note',
                    label: 'Make a copy of this note',
                    keywords: 'duplicate copy clone',
                    icon: 'duplicate' as const,
                    run: noteActions.duplicate,
                  },
                ]),
            // Every tool of the row of formatting tools is a row here as
            // well, from the one list of `lib/format-toolbar.ts` (record
            // 0094). The palette runs an action after it has closed, so the
            // editor takes the focus back.
            ...(noteActions.format === null
              ? []
              : formatPaletteActions(
                  noteActions.formatRows(),
                  noteActions.format,
                )),
            ...(noteActions.deleteAndLeave === null
              ? []
              : [
                  {
                    id: 'move-note-to-trash',
                    label: moveNoteToTrashPaletteLabel,
                    keywords: 'delete trash remove',
                    icon: noteTrashRow.icon,
                    run: noteActions.deleteAndLeave,
                  },
                ]),
          ]),
      {
        id: 'trash',
        label: 'Go to Trash',
        keywords: 'deleted restore',
        icon: trashPageGlyph,
        run: () => {
          void navigate(`/w/${workspaceId}/trash`);
        },
      },
      {
        id: 'published-links',
        label: `Go to ${publishedLinksTitle}`,
        keywords: 'publish link share revoke reader',
        icon: 'published-links' as const,
        run: () => {
          void navigate(`/w/${workspaceId}/published`);
        },
      },
      // Only an administrator manages the accounts (record 0109).
      ...(session.account?.installationRole === 'administrator'
        ? [
            {
              id: 'accounts',
              label: `Go to ${accountsTitle}`,
              keywords: 'accounts invite invitation people users administrator',
              icon: 'accounts' as const,
              run: (): void => {
                void navigate(`/w/${workspaceId}/accounts`);
              },
            },
          ]
        : []),
      // One row per workspace of the account, so a switch is reachable from
      // the keyboard alone. The note search of the palette stays inside the
      // open workspace, because isolation is the point of record 0049.
      ...otherWorkspaces.map((entry) => ({
        id: `workspace-${entry.workspaceId}`,
        label: `Go to ${entry.name}`,
        keywords: 'workspace switch change area',
        icon: 'workspace' as const,
        run: (): void => {
          void navigate(`/w/${entry.workspaceId}`);
        },
      })),
      {
        id: 'settings',
        label: 'Open Settings',
        keywords: 'account theme appearance preferences',
        icon: 'settings' as const,
        run: () => {
          openSettings();
        },
      },
    ],
    [
      accountZone,
      cycleTheme,
      daily.open,
      files.limitNotice,
      files.loading,
      files.notes,
      navigate,
      newNote.create,
      noteActions,
      openSettings,
      otherWorkspaces,
      phoneMenu,
      selectedFolder,
      toggleSidebar,
      toggleSide,
      sideControls,
      templates.settings,
      themeIconName,
      params.list,
      workspaceId,
    ],
  );

  const ShortcutsView = shortcutsDialog?.view ?? null;
  const PaletteView = paletteView?.view ?? null;

  return (
    <SyncProvider value={sync}>
      <DeleteNoticeProvider>
        <div
          ref={geometry.frame}
          data-frame-drawer={geometry.drawer || undefined}
          data-frame-left={displayedSidebar.collapsed ? 'hidden' : 'open'}
          data-frame-right={
            sideVisible ? (overlay ? 'overlay' : 'open') : 'hidden'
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
            inert={navigationModal}
            className={buttonClassName({
              variant: 'primary',
              size: 'compact',
              className:
                'fixed left-2 top-2 z-50 -translate-y-20 focus-visible:translate-y-0',
            })}
            href="#notes-content"
          >
            Skip to content
          </a>

          {/*
            The gap is one step on a phone and the cluster step from the
            medium width up. A phone header carries the drawer toggle, the
            name of the note, the note menu, Search and the account, where it
            carried History and Publish as well (decision 0069). Each
            icon-only control is compact: it keeps its touch target and draws
            the smaller mark that every other control of the product draws.

            The control at each end takes `edgeControlClassName`, which pulls
            its touch box into the gutter so the mark a person reads sits on
            the same line as the title of the page below. Without it the
            toggle stood 14 px inside the gutter on a phone and the avatar
            stood 10 px inside it, so one bar showed three different edges.
          */}
          <Inline
            as="header"
            inert={navigationModal || sheetOpen}
            data-scroll-edge="above"
            data-edge-always=""
            gap={{ fine: 2, coarse: 1 }}
            className={`z-30 flex h-frame-header shrink-0 items-center ${fixedRegionClasses('bottom')} bg-surface  ${pageGutter}`}
          >
            <IconButton
              size="header"
              buttonRef={menuButtonRef}
              variant="ghost"
              slotClassName={geometry.drawer ? '' : 'md:hidden'}
              label="Open navigation"
              glyph={<MenuIcon />}
              ariaControls="notes-sidebar"
              ariaExpanded={drawerOpen}
              onClick={() => {
                if (!drawerOpen) rememberOpener(menuButtonRef.current);
                setDrawerOpen((open) => !open);
              }}
            />
            {!geometry.drawer && (
              <IconButton
                size="header"
                buttonRef={desktopMenuButtonRef}
                variant="ghost"
                slotClassName="max-md:hidden"
                label={
                  displayedSidebar.collapsed
                    ? 'Show the sidebar'
                    : 'Hide the sidebar'
                }
                tooltip={
                  displayedSidebar.collapsed ? 'Show sidebar' : 'Hide sidebar'
                }
                glyph={<PanelLeftIcon />}
                ariaControls="notes-sidebar"
                ariaExpanded={!displayedSidebar.collapsed}
                onClick={toggleSidebar}
              />
            )}

            <Breadcrumb
              parts={breadcrumbParts({
                workspaceId,
                workspaceName: openWorkspace?.name ?? '',
                notePath: openNotePath,
                leaf: routeName,
                parent: routeParent,
              })}
              onSelectFolder={(folder) => {
                folders.openFolder(folder);
                setSelectedFolder(folder);
              }}
            />

            <HeaderSlot className="shrink-0 empty:hidden" />

            <FreshnessBadge />

            {/*
              A hand written button and not a `Button`, because the word and
              the key hint each appear at a width of their own. Every class it
              draws still comes from the one recipe of a control (record
              0065): the compact outer box keeps the touch target and the
              surface inside it is what a person sees.
            */}
            <Button
              variant="ghost"
              size="compact"
              optical
              hideTextOnPhone
              icon={<SearchIcon />}
              label="Search"
              buttonRef={searchButton}
              onClick={() => {
                searchButton.current?.focus({ preventScroll: true });
                openPalette();
              }}
            >
              <Inline gap={2}>
                <span className="max-md:hidden">Search</span>
                <span className="max-lg:hidden">
                  <KeyHint keys={paletteKeys} />
                </span>
              </Inline>
            </Button>

            {sideControls && (
              <IconButton
                size="header"
                buttonRef={sideButton}
                variant="ghost"
                glyph={<PanelLeftIcon className="rotate-180" />}
                label={
                  sideVisible ? 'Hide the side panel' : 'Show the side panel'
                }
                tooltip={sideVisible ? 'Hide side panel' : 'Show side panel'}
                ariaControls="frame-side"
                ariaExpanded={sideVisible}
                onClick={() => toggleSide(sideButton.current)}
              />
            )}
            <Menu
              label={accountLabel}
              tooltip="Account"
              icon={<span className={avatarClassName()}>{accountInitial}</span>}
              header={
                <>
                  <p className="m-0 truncate text-title-header text-strong">
                    {accountName}
                  </p>
                  {session.account?.email &&
                  session.account.email !== accountName ? (
                    <p className="m-0 truncate text-secondary text-muted">
                      {session.account.email}
                    </p>
                  ) : null}
                </>
              }
              items={accountItems}
              pinned={signOutItem}
              compact
              trigger="avatar"
            />
          </Inline>

          <div
            ref={drawerScrimRef}
            data-drawer-scrim=""
            className={`fixed inset-0 z-30 bg-scrim/70 ${transitionPanelScrim} ${navigationModal ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            role="presentation"
            onClick={() => setDrawerOpen(false)}
          />

          <aside
            ref={sidebarRef}
            id="notes-sidebar"
            className={drawerClassName(
              drawerOpen,
              displayedSidebar,
              geometry.drawer,
            )}
            aria-label="Notes navigation"
            inert={
              sheetOpen ||
              (usesDrawer ? !drawerOpen : displayedSidebar.collapsed)
            }
            aria-modal={navigationModal ? true : undefined}
            role={navigationModal ? 'dialog' : undefined}
            tabIndex={navigationModal ? -1 : undefined}
          >
            <SidebarViewBar
              workspaceId={workspaceId}
              view={sidebarView}
              onChoose={(view) => {
                setSidebarView(view);
                if (view === 'tasks')
                  void navigate('/w/' + workspaceId + '/tasks/today');
                else if (view === 'notes' && framePage === 'tasks')
                  void navigate('/w/' + workspaceId);
              }}
              onNavigate={() => setDrawerOpen(false)}
            />
            <Stack className="h-full min-w-0 flex-1">
              <Sidebar
                workspaceId={workspaceId}
                view={sidebarView}
                selectedFolder={selectedFolder}
                folderCreation={folderCreation}
                folders={folders}
                knownFolders={allFolders}
                newNoteProblem={newNote.error}
                onSelectFolder={setSelectedFolder}
                onNavigate={() => setDrawerOpen(false)}
                onNewFolderIn={(folder) => setNewFolderParent(folder)}
                onPublish={setPublishScope}
                onMove={(items, returnFocus) =>
                  setMoveItems({ items, returnFocus })
                }
                onNewNoteIn={(folder) => newNote.create(folder)}
                onNewWorkspace={() => setWorkspaceDialog('create')}
                onRenameWorkspace={() => setWorkspaceDialog('rename')}
                onDeleteWorkspace={() => setWorkspaceDialog('delete')}
                onClose={() => setDrawerOpen(false)}
              />
            </Stack>
          </aside>

          <div className="contents">
            {!geometry.drawer && !navigationModal && (
              <FrameSeparator
                edge="left"
                controls="notes-sidebar"
                {...geometry.left}
              />
            )}
          </div>
          <ApplicationContent
            id="notes-content"
            inert={navigationModal || sheetOpen}
            sideRegion={sideVisible && !overlay}
            sidebar={!displayedSidebar.collapsed && !geometry.drawer}
          >
            <FrameNotices note={framePage === 'note' && noteActions !== null}>
              {session.account?.controls.trialState === undefined ||
              session.account.controls.trialState === 'none' ? null : (
                <Suspense fallback={null}>
                  <TrialNotice />
                </Suspense>
              )}
              {planPortal.error === '' ? null : (
                <Notice tone="problem" message={planPortal.error}>
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={() => {
                      void planPortal.open(planActionPath('upgrade'), true);
                    }}
                  >
                    Try again
                  </Button>
                </Notice>
              )}
              <UpdateNotice
                store={store.store}
                ownerId={syncSession.ownerId}
                required={sync.state.kind === 'update-required'}
                onFlushDrafts={flushNoteDraft}
                onStopQueue={syncSession.stop}
              />
              {session.error === null ? null : (
                <Notice tone="info" message={session.error} />
              )}
              {theme.syncError === null ? null : (
                <Notice tone="info" message={theme.syncError} />
              )}
              {paletteFailed ? (
                <Notice
                  tone="problem"
                  message="Search did not load. Try again."
                >
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={openPalette}
                  >
                    Try again
                  </Button>
                </Notice>
              ) : null}
              {shortcutsFailed ? (
                <Notice tone="problem" message={shortcutsLoadFailure}>
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={() => setShortcutsFailed(false)}
                  >
                    Close
                  </Button>
                </Notice>
              ) : null}
              {persistence.notice.kind === 'quiet' ? (
                <Notice
                  tone="info"
                  message={persistence.notice.message}
                  compact
                >
                  <IconButton
                    glyph={<CloseIcon />}
                    label="Dismiss offline storage notice"
                    onClick={persistence.close}
                  />
                </Notice>
              ) : persistence.notice.kind === 'at-risk' ? (
                <Notice tone="problem" message={persistence.notice.message} />
              ) : null}
            </FrameNotices>
            {/*
              Every page header of the frame draws the one back control, to
              the page above it (record 0138).
            */}
            <PageBackProvider value={<BackLink />}>
              <FrameSideTarget.Provider value={sideContext}>
                <Outlet />
              </FrameSideTarget.Provider>
            </PageBackProvider>
          </ApplicationContent>
          {sheetOpen && (
            <div
              aria-hidden="true"
              data-frame-side-scrim=""
              className="fixed inset-0 z-30 bg-scrim/70"
              onClickCapture={dropSecondTap}
              onClick={closeOverlay}
            />
          )}
          <aside
            id="frame-side"
            aria-label={
              framePage === 'tasks'
                ? 'Task details'
                : framePage === 'note'
                  ? 'Outline'
                  : 'On this page'
            }
            inert={navigationModal}
            hidden={!sideVisible}
            onClickCapture={dropSecondTap}
            className={`${overlay ? frameSideSheetClass : frameSideClass} ${sideVisible ? 'flex' : 'hidden'}`}
          >
            {overlay && (
              <PhoneSheetHeader
                title={
                  framePage === 'tasks'
                    ? 'Task details'
                    : framePage === 'note'
                      ? 'Outline'
                      : 'On this page'
                }
                closeLabel="Close the side panel"
                closeRef={sideCloseButton}
                onClose={closeOverlay}
              />
            )}
            <div ref={setSideTarget} className="flex-1 overflow-y-auto" />
          </aside>
          {/* A dialog keeps this container inert while a separator mounts. */}
          <div className="contents">
            {sideControls &&
              !navigationModal &&
              !overlay &&
              (band === 'wide' || sideVisible) && (
                <FrameSeparator
                  edge="right"
                  controls="frame-side"
                  {...geometry.right}
                  size={
                    band === 'wide'
                      ? geometry.right.size
                      : { ...geometry.right.size, collapsed: false }
                  }
                  commit={(next) => {
                    if (band === 'wide') {
                      geometry.right.commit(next);
                      return;
                    }
                    // Only the width is kept outside the wide band.
                    geometry.right.commit({
                      ...next,
                      collapsed: geometry.right.saved.collapsed,
                    });
                    if (next.collapsed) closeOverlay();
                  }}
                />
              )}
          </div>

          <DeleteNoticeBar />

          {PaletteView === null ? null : (
            <PaletteView
              open={paletteOpen}
              onOpenChange={setPaletteOpen}
              workspaceId={workspaceId}
              notes={files.notes}
              store={store.store}
              accountId={accountId}
              actions={paletteActions}
            />
          )}
          <SettingsModalHost workspaceId={workspaceId} />
          <WorkspaceToasts workspaceId={workspaceId} />
          {signOut.dialog}
          {shortcutsOpen && ShortcutsView !== null ? (
            <ShortcutsView open onClose={() => setShortcutsOpen(false)} />
          ) : null}
          {openWorkspace === null ? null : (
            <>
              <NewWorkspaceDialog
                open={workspaceDialog === 'create'}
                onClose={() => setWorkspaceDialog(null)}
                workspaces={allWorkspaces}
                onCreated={(created) => {
                  // The server answered with the whole workspace, so the list
                  // already holds it before the address names it.
                  workspace.adopt(created);
                  void navigate(`/w/${created.workspaceId}`);
                  setDrawerOpen(false);
                }}
              />
              <EditWorkspaceDialog
                open={workspaceDialog === 'rename'}
                onClose={() => setWorkspaceDialog(null)}
                workspace={openWorkspace}
                workspaces={allWorkspaces}
                onSaved={workspace.reload}
              />
              <DeleteWorkspaceDialog
                open={workspaceDialog === 'delete'}
                onClose={() => setWorkspaceDialog(null)}
                workspace={openWorkspace}
                onDeleted={() => {
                  const next = workspaceAfterRemoval(
                    allWorkspaces,
                    workspaceId,
                  );
                  workspace.forget(workspaceId);
                  if (next !== null) void navigate(`/w/${next.workspaceId}`);
                  setDrawerOpen(false);
                }}
              />
            </>
          )}
          <NewFolderDialog
            open={newFolderParent !== null}
            onClose={() => setNewFolderParent(null)}
            folders={allFolders}
            parent={newFolderParent ?? ''}
            onCreated={folderCreation.onCreated}
          />
          {publishScope === null ? null : (
            <Suspense fallback={null}>
              <PublishDialog
                open
                onClose={() => setPublishScope(null)}
                workspaceId={workspaceId}
                scope={publishScope}
                notes={files.notes}
              />
            </Suspense>
          )}
          {session.account === null || moveItems === null ? null : (
            <MoveItemsDialog
              open
              onClose={() => setMoveItems(null)}
              store={store.store}
              accountId={session.account.accountId}
              workspaceId={workspaceId}
              area={files}
              folders={allFolders}
              emptyFolders={files.emptyFolders}
              items={moveItems.items}
              returnFocus={moveItems.returnFocus}
              onFolderMoved={files.moveEmptyFolders}
            />
          )}
        </div>
      </DeleteNoticeProvider>
    </SyncProvider>
  );
}

/** Whether this session already created one version of any note. */
function useSavedOnce(): boolean {
  const saved = useNoteSaveFact((report) => report?.lastSavedAt != null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (saved) setSeen(true);
  }, [saved]);
  return seen;
}
