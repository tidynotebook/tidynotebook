import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router';
import type { Workspace } from '@tidynotebook/api-client';
import { useLocalStore } from '../app/store.ts';
import { useSession } from '../app/session.ts';
import { useTheme } from '../app/theme.ts';
import { useWorkspace } from '../app/workspace.ts';
import { useOpenPortal } from '../features/accounts/open-portal.ts';
import { today } from '../features/daily-notes/account-day.ts';
import { useDailyNotes } from '../features/daily-notes/daily-notes-context.ts';
import { useCreateNote } from '../features/notes/new-note.tsx';
import { taskOfAddress } from '../features/tasks/task-path.ts';
import { holdComingTaskName } from '../features/tasks/held-task-name.ts';
import { useCloseTask } from '../features/tasks/use-close-task.ts';
import { knownFolderPaths } from '../lib/folder-selection.ts';
import { createModuleLoad } from '../lib/module-load.ts';
import { track, viewChanged, viewOfPath } from '../lib/product-analytics.ts';
import { settingsValueOf } from '../lib/settings-address.ts';
import { nextThemeChoice } from '../lib/theme-choice.ts';
import { useToggleFavouriteNote } from './favourites-context.ts';
import { useFiles } from './files-context.ts';
import type { FrameDialog } from './frame-dialogs.tsx';
import { useOpenSettings } from './open-settings.ts';
import type { PaletteCommands } from './palette-actions.ts';
import { useRoutePage } from './route-page.ts';
import { useSignOut } from './sign-out.tsx';
import { useFolderCreation } from './use-folder-creation.ts';
import { useFolderFromAddress } from './use-folder-from-address.ts';
import { useFrameKeys } from './use-frame-keys.ts';
import { useFrameSize } from './use-frame-size.ts';
import { useOnDemandView } from './use-on-demand-view.ts';
import { useOpenFolders } from './use-open-folders.ts';
import { useOpenedNoteRecord } from './use-opened-note-record.ts';
import { usePaletteFrame } from './use-palette-frame.ts';
import { useSelectedFolder } from './use-selected-folder.ts';
import { useSidebar } from './use-sidebar.ts';
import { useSidePanel } from './use-side-panel.ts';
import { useStartAction } from './use-start-action.ts';

/**
 * The list of shortcuts comes from the editor package, which loads the
 * editor engine, so the dialog loads when it opens and the first screen reads
 * no editor code. A dialog that does not arrive is stated in place, and the
 * screen stays.
 */
const loadCommandPalette = createModuleLoad(
  async () => (await import('./command-palette.tsx')).CommandPalette,
);
const loadShortcutsDialog = createModuleLoad(
  async () => (await import('./shortcuts.tsx')).ShortcutsDialog,
);

const noWorkspaces: readonly Workspace[] = [];

/** The role is not known while the list of workspaces loads. */
const mayMake = (workspace: Workspace | null): boolean =>
  workspace !== null && workspace.role !== 'viewer';

export type ShellFrameModel = ReturnType<typeof useShellFrame>;

/** Reports the page or the Settings section that the address opens. */
function useViewReport() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    viewChanged(
      settingsValueOf(search) === null ? viewOfPath(pathname) : 'settings',
    );
  }, [pathname, search]);
}

/** The views that a key opens, and that load at their first opening. */
function useKeyedViews(workspaceId: string) {
  const palette = useOnDemandView(
    loadCommandPalette,
    workspaceId,
    'Search notes, tasks, and actions',
    () => track('ui.view_changed', { view: 'search' }),
  );
  const shortcuts = useOnDemandView(
    loadShortcutsDialog,
    workspaceId,
    'Search shortcuts',
  );
  const [step, setStep] = useState<string | null>(null);
  const { request } = palette;
  const newest = useRef(request);
  newest.current = request;
  const openStep = useCallback((actionId: string): void => {
    setStep(actionId);
    newest.current();
  }, []);
  return {
    palette: {
      ...palette,
      step,
      request: () => {
        setStep(null);
        request();
      },
    },
    openStep,
    shortcuts,
  };
}

/** The folders of the tree, and the one that receives a new item. */
function useFolderTree(
  accountId: string | null,
  workspaceId: string,
  openNotePath: string | null,
) {
  const { paths, emptyFolders, loading } = useFiles();
  // Every folder the tree can show: the ones the note paths imply and the
  // ones that hold no note yet.
  const known = useMemo(
    () => knownFolderPaths(paths, emptyFolders),
    [paths, emptyFolders],
  );
  const [selected, select] = useSelectedFolder({
    workspaceId,
    openNotePath,
    folders: known,
    loading,
  });
  return { ...useOpenFolders(accountId, workspaceId), known, selected, select };
}

/** The state of the application frame, which its views share. */
export function useShellFrame(workspaceId: string) {
  const { pathname, key: navigation } = useLocation();
  const params = useParams();
  const [query] = useSearchParams();
  const navigate = useNavigate();
  const page = useRoutePage();
  useViewReport();
  const session = useSession();
  const { account } = session;
  const accountId = account?.accountId ?? null;
  const { store } = useLocalStore();
  const files = useFiles();
  const workspace = useWorkspace();
  const workspaces =
    workspace.state.status === 'ready'
      ? workspace.state.workspaces
      : noWorkspaces;
  const openWorkspace =
    workspaces.find((entry) => entry.workspaceId === workspaceId) ?? null;

  const openSettings = useOpenSettings();
  const signOut = useSignOut(workspaceId);
  const portal = useOpenPortal();
  const { palette, openStep, shortcuts } = useKeyedViews(workspaceId);
  const [dialog, openDialog] = useState<FrameDialog | null>(null);

  const geometry = useFrameSize(page === 'note');
  const side = useSidePanel({
    geometry,
    page,
    pathname,
    list: params.list,
    taskId:
      page === 'tasks'
        ? taskOfAddress(params.taskId, query.get('task'))
        : undefined,
    closeTask: useCloseTask(workspaceId, params.list ?? ''),
  });
  const sidebar = useSidebar(geometry, side);

  // The note the screen shows right now, so a create action puts its result
  // next to it. The path and not the identifier, because a note that moves to
  // another folder moves the create parent with it.
  const fileId = params.fileId ?? null;
  const openNotePath = useMemo(
    () => files.notes.find((note) => note.fileId === fileId)?.path ?? null,
    [fileId, files.notes],
  );
  useOpenedNoteRecord(accountId, workspaceId, page === 'note' ? fileId : null);
  const folders = useFolderTree(accountId, workspaceId, openNotePath);
  const revealOwner = useMemo(
    () => ({
      accountId,
      workspaceId,
      routeKey: navigation,
      view: sidebar.view,
    }),
    [accountId, workspaceId, navigation, sidebar.view],
  );
  const folderCreation = useFolderCreation(
    revealOwner,
    files.addEmptyFolder,
    folders.openFolder,
    folders.select,
  );
  useFolderFromAddress({
    onNotesPage: page === 'notes',
    folders: folders.known,
    treeShown: sidebar.view === 'notes',
    showTree: () => sidebar.chooseView('notes'),
    reveal: (folder, createReveal) => {
      sidebar.show();
      folderCreation.reveal(folder, createReveal);
    },
  });

  const newNote = useCreateNote(store, accountId, workspaceId);
  const daily = useDailyNotes();
  const theme = useTheme();
  const newFolder = (parent: string) =>
    openDialog({ kind: 'new-folder', parent });
  const commands: PaletteCommands = {
    go: (path) => void navigate(path),
    addTask: (path) => holdComingTaskName(() => void navigate(path)),
    newNote: newNote.create,
    newFolder,
    openToday: () =>
      void daily.open(today(account?.preferences.tasks?.timeZone)),
    toggleFavourite: useToggleFavouriteNote(),
    toggleSidePanel: () => side.toggle(),
    toggleSidebar: sidebar.toggle,
    cycleTheme: () => theme.setChoice(nextThemeChoice(theme.choice)),
    openShortcuts: shortcuts.request,
    openSettings: () => openSettings(),
    moveNote: (note) => openDialog({ kind: 'move', items: [note] }),
  };
  const readOnly = openWorkspace?.role === 'viewer';
  useFrameKeys({
    loadPalette: () => void loadCommandPalette(),
    openPalette: palette.request,
    newNote: () => mayMake(openWorkspace) && newNote.create(folders.selected),
    toggleSidePanel: () => side.available && side.toggle(),
    toggleSidebar: sidebar.toggle,
    openSettings: () => openSettings(),
    openShortcuts: shortcuts.request,
  });

  useStartAction(store === null ? undefined : openWorkspace?.role, {
    'new-note': () => openDialog({ kind: 'start-note' }),
    today: commands.openToday,
    search: palette.request,
  });
  const paletteFrame = usePaletteFrame(
    {
      workspaceId,
      readOnly,
      folder: folders.selected,
      sidePanel: side.available,
    },
    workspaces,
    commands,
  );

  return {
    workspaceId,
    page,
    fileId,
    openNotePath,
    session,
    accountId,
    store,
    files,
    workspace,
    workspaces,
    openWorkspace,
    geometry,
    side,
    sidebar,
    folders,
    folderCreation,
    newNote,
    newFolder,
    readOnly,
    theme,
    palette,
    openStep,
    paletteFrame,
    shortcuts,
    dialog,
    openDialog,
    /** Closes a dialog, unless another one replaced it. */
    closeDialog: (kind: FrameDialog['kind']) =>
      openDialog((current) => (current?.kind === kind ? null : current)),
    portal,
    openSettings,
    signOut,
    go: commands.go,
  };
}
