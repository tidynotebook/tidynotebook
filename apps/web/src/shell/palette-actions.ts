/**
 * The actions of the command palette.
 *
 * The frame states what is open and what the person can do. This module turns
 * that into rows, and it loads with the palette. The palette builds the rows
 * when it opens, so the formatting tools follow the caret of that moment.
 */
import { holdComingTask } from '../features/tasks/hold-coming-task.ts';
import type { RefObject } from 'react';
import type { Workspace } from '@tidynotebook/api-client';
import type { TemplateSettings } from '@tidynotebook/core';
import type { NoteScreenActions } from '../features/editor/note-actions-context.ts';
import { publishedLinksTitle } from '../features/publishing/published-links-title.ts';
import { accountsTitle } from '../lib/account-routes.ts';
import { trashPageGlyph } from '../lib/delete-label.ts';
import type { DailyNeighbours } from '../lib/daily-note.ts';
import type { DragItem } from '../lib/folder-moves.ts';
import type { MemberSettingsState } from '../lib/member-settings.ts';
import {
  favouriteLabel,
  nextDayLabel,
  previousDayLabel,
  moveNoteToTrashPaletteLabel,
  noteTrashRow,
} from '../lib/note-menu.ts';
import {
  formatPaletteActions,
  type ActionIconName,
  type PaletteAction,
} from '../lib/palette-items.ts';
import {
  templatePalettePick,
  type TemplateNoteList,
} from '../lib/templates.ts';
import { focusMode } from '../lib/view-switch.ts';
import { filterPick } from '../lib/palette-filters.ts';
import { makeTaskShortcut } from '../lib/make-task-key.ts';
import {
  newNoteKeys,
  settingsKeys,
  shortcutsKeys,
  sidePanelKeys,
} from './frame-keys.ts';

/** The key line that shows or hides the sidebar, as the table writes it. */
const sidebarKeys = 'Cmd or Ctrl + \\';

/** What an action of the palette runs in the frame. */
export type PaletteCommands = {
  /** Opens an address inside the application. */
  readonly go: (path: string) => void;
  readonly newNote: (folder: string) => void;
  readonly newFolder: (parent: string) => void;
  readonly openToday: () => void;
  readonly toggleFavourite: (fileId: string) => void;
  readonly toggleSidePanel: () => void;
  readonly toggleSidebar: () => void;
  readonly cycleTheme: () => void;
  readonly openShortcuts: () => void;
  readonly openSettings: () => void;
  /** Asks for the folder that takes a note. */
  readonly moveNote: (note: DragItem) => void;
};

/** What the frame shows while the palette is open. */
export type PaletteFrame = {
  readonly workspaceId: string;
  /** The open list that takes new tasks, or `undefined` on another page. */
  readonly taskList: string | undefined;
  readonly readOnly: boolean;
  readonly administrator: boolean;
  readonly mayPublish: boolean;
  /** The folder that receives a new note. */
  readonly folder: string;
  /** A phone has no key to list and no sidebar to collapse. */
  readonly phone: boolean;
  readonly sidePanel: boolean;
  readonly themeIcon: ActionIconName;
  readonly note: NoteScreenActions | null;
  /** The open note is a favourite of the person. */
  readonly favourite: boolean;
  /** The daily notes around the open one. */
  readonly days: DailyNeighbours;
  readonly otherWorkspaces: readonly Workspace[];
  readonly templates: MemberSettingsState<TemplateSettings>;
  readonly notes: TemplateNoteList;
  /** The newest commands, so an action runs what the frame does now. */
  readonly commands: RefObject<PaletteCommands>;
};

/** Opens the add line of the task list at `path`. */
export const addTask = (
  { commands }: Pick<PaletteFrame, 'commands'>,
  path: string,
): void => holdComingTask(path, () => commands.current.go(path));

/** The rows that a person who can write reads first. */
function createActions({
  workspaceId,
  taskList,
  folder,
  commands,
}: PaletteFrame): readonly PaletteAction[] {
  const place = folder === '' ? '' : ` in ${folder}`;
  return [
    {
      id: 'add-task',
      label: 'Add task',
      keywords: 'create new reminder deadline',
      icon: 'new-note',
      run: () =>
        addTask(
          { commands },
          `/w/${workspaceId}/tasks/${taskList ?? 'today'}?add=1`,
        ),
    },
    {
      id: 'new-note',
      label: 'New note' + place,
      keywords: 'create add',
      icon: 'new-note',
      keys: newNoteKeys,
      run: () => commands.current.newNote(folder),
    },
    {
      id: 'new-folder',
      label: 'New folder' + place,
      keywords: 'create add group',
      icon: 'new-folder',
      run: () => commands.current.newFolder(folder),
    },
    {
      id: 'today',
      label: "Open today's note",
      keywords: 'daily journal day date today',
      icon: 'today',
      run: () => commands.current.openToday(),
    },
  ];
}

/** An action of the open note, or nothing when the note does not offer it. */
function offered(
  run: (() => void) | null,
  action: Omit<PaletteAction, 'run' | 'pick'>,
): readonly PaletteAction[] {
  return run === null ? [] : [{ ...action, run }];
}

function noteActions(
  note: NoteScreenActions,
  { workspaceId, favourite, days, templates, notes, commands }: PaletteFrame,
): readonly PaletteAction[] {
  const openDay = (fileId: string | null) =>
    fileId === null
      ? null
      : () => commands.current.go(`/w/${workspaceId}/notes/${fileId}`);
  return [
    ...offered(openDay(days.previous), {
      id: 'previous-day',
      label: previousDayLabel,
      keywords: 'journal day date before yesterday earlier back',
      icon: 'previous-day',
    }),
    ...offered(openDay(days.next), {
      id: 'next-day',
      label: nextDayLabel,
      keywords: 'journal day date after tomorrow later forward',
      icon: 'next-day',
    }),
    {
      id: 'history',
      label: 'Open the history of this note',
      keywords: 'versions revisions',
      icon: 'history',
      run: () =>
        commands.current.go(`/w/${workspaceId}/notes/${note.fileId}/history`),
    },
    {
      id: 'favourite-note',
      label: favouriteLabel(favourite),
      keywords: 'favorite star pin bookmark sidebar top',
      icon: 'favourite',
      run: () => commands.current.toggleFavourite(note.fileId),
    },
    note.headingLinkAction,
    ...offered(note.makeTask, {
      id: 'make-task',
      label: 'Make a task from this line',
      keywords: 'to-do todo reminder selection selected lines check box',
      icon: 'task-list',
      keys: makeTaskShortcut.keys,
    }),
    ...offered(note.moveToFolder, {
      id: 'move-note',
      label: 'Move this note to a folder',
      keywords: 'move folder organize relocate',
      icon: 'move',
    }),
    ...offered(note.attachImage, {
      id: 'attach-image',
      label: 'Attach an image to this note',
      keywords: 'insert add embed image picture photo upload file',
      icon: 'image',
    }),
    // The templates of the folder of the member are the second step of this
    // action, in the same palette.
    ...(note.insertTemplate === null
      ? []
      : [
          {
            id: 'insert-template',
            label: 'Insert from template',
            keywords: 'template copy paste fill snippet insert',
            icon: 'template' as const,
            pick: templatePalettePick({
              settings: templates,
              list: notes,
              openFileId: note.fileId,
              choose: note.insertTemplate,
              newTemplate: (folder) => commands.current.newNote(folder),
            }),
          },
        ]),
    ...offered(note.exportMarkdown, {
      id: 'export-note',
      label: 'Export as Markdown',
      keywords: 'export download save file markdown',
      icon: 'export',
    }),
    ...offered(note.exportHtml, {
      id: 'export-note-html',
      label: 'Export as HTML',
      keywords: 'export download save file html web page',
      icon: 'export',
    }),
    ...offered(note.printNote, {
      id: 'print-note',
      label: 'Print note',
      keywords: 'print paper pdf',
      icon: 'print',
    }),
    ...offered(note.copyMarkdown, {
      id: 'copy-note',
      label: 'Copy this note as Markdown',
      keywords: 'copy clipboard markdown text whole all source',
      icon: 'copy-markdown',
    }),
    ...offered(note.share, {
      id: 'share-note',
      label: 'Share this note with another app',
      keywords: 'share send message mail text file',
      icon: 'share',
    }),
    ...offered(note.publish, {
      id: 'publish-note',
      label: 'Publish this note',
      keywords: 'publish link share read only reader',
      icon: 'publish',
    }),
    ...offered(note.duplicate, {
      id: 'duplicate-note',
      label: 'Make a copy of this note',
      keywords: 'duplicate copy clone',
      icon: 'duplicate',
    }),
    // Every tool of the row of formatting tools is a row here as well, from
    // the one list of `lib/format-toolbar.ts`. The palette runs an action after
    // it has closed, so the editor takes the focus back.
    ...(note.format === null
      ? []
      : formatPaletteActions(note.formatRows(), note.format)),
    ...note.blockRows(),
    ...offered(note.deleteAndLeave, {
      id: 'move-note-to-trash',
      label: moveNoteToTrashPaletteLabel,
      keywords: 'delete trash remove',
      careful: true,
      icon: noteTrashRow.icon,
    }),
  ];
}

const foldRows = [
  ['section', 'Fold this section', 'collapse-all'],
  ['all', 'Fold all sections', 'collapse-all'],
  ['open', 'Open all sections', 'expand-all'],
] as const;

/** The rows that change what the frame shows. */
function viewActions({
  phone,
  note,
  sidePanel,
  themeIcon,
  commands,
}: PaletteFrame): readonly PaletteAction[] {
  const actions: PaletteAction[] = [
    {
      id: 'filter-notes',
      label: 'Filter notes',
      keywords: 'search find by folder tag date to-do without exclude',
      icon: 'filter',
      pick: filterPick,
    },
  ];
  if (sidePanel)
    actions.push({
      id: 'toggle-side-region',
      label: 'Show or hide the side panel',
      keywords: 'details outline panel region',
      icon: 'sidebar',
      keys: sidePanelKeys,
      run: () => commands.current.toggleSidePanel(),
    });
  if (!phone)
    actions.push({
      id: 'toggle-sidebar',
      label: 'Show or hide the sidebar',
      keywords: 'sidebar panel collapse expand navigation tree',
      icon: 'sidebar',
      keys: sidebarKeys,
      run: () => commands.current.toggleSidebar(),
    });
  if (note !== null) {
    const applies = note.foldActions();
    for (const [action, label, icon] of foldRows) {
      if (!applies.includes(action)) continue;
      actions.push({
        id: `fold-${action}`,
        label,
        keywords: 'fold collapse unfold expand heading section',
        icon,
        run: () => note.fold(action),
      });
    }
  }
  if (note !== null)
    actions.push({
      id: 'toggle-focus-mode',
      label: focusMode.read() ? 'Turn off focus mode' : 'Turn on focus mode',
      keywords: 'zen distraction free writing typewriter hide panels quiet',
      icon: 'sidebar',
      run: () => focusMode.set(!focusMode.read()),
    });
  actions.push({
    id: 'toggle-theme',
    label: 'Toggle theme',
    keywords: 'dark light system palette',
    icon: themeIcon,
    run: () => commands.current.cycleTheme(),
  });
  if (!phone)
    actions.push({
      id: 'shortcuts',
      label: 'Show keyboard shortcuts',
      keywords: 'keys help',
      keys: shortcutsKeys,
      icon: 'keyboard',
      run: () => commands.current.openShortcuts(),
    });
  return actions;
}

/** The rows that open another page or workspace. */
function pageActions({
  workspaceId,
  administrator,
  mayPublish,
  otherWorkspaces,
  commands,
}: PaletteFrame): readonly PaletteAction[] {
  const open = (path: string) => () => commands.current.go(path);
  return [
    {
      id: 'trash',
      label: 'Go to Trash',
      keywords: 'deleted restore',
      icon: trashPageGlyph,
      run: open(`/w/${workspaceId}/trash`),
    },
    ...(mayPublish
      ? [
          {
            id: 'published-links',
            label: `Go to ${publishedLinksTitle}`,
            keywords: 'publish link share revoke reader',
            icon: 'published-links',
            run: open(`/w/${workspaceId}/published`),
          } as const,
        ]
      : []),
    // Only an administrator manages the accounts.
    ...(administrator
      ? [
          {
            id: 'accounts',
            label: `Go to ${accountsTitle}`,
            keywords: 'accounts invite invitation people users administrator',
            icon: 'accounts' as const,
            run: open(`/w/${workspaceId}/accounts`),
          },
        ]
      : []),
    // One row per workspace of the account, so a switch is reachable from the
    // keyboard alone. The note search of the palette stays inside the open
    // workspace, because workspaces are isolated from each other.
    ...otherWorkspaces.map((entry) => ({
      id: `workspace-${entry.workspaceId}`,
      label: `Go to ${entry.name}`,
      keywords: 'workspace switch change area',
      icon: 'workspace' as const,
      run: open(`/w/${entry.workspaceId}`),
    })),
    {
      id: 'settings',
      label: 'Open Settings',
      keywords: 'account theme appearance preferences',
      icon: 'settings',
      keys: settingsKeys,
      run: () => commands.current.openSettings(),
    },
  ];
}

/** Every action of the palette, in the order of the list. */
export function paletteActions(frame: PaletteFrame): readonly PaletteAction[] {
  return [
    ...(frame.readOnly ? [] : createActions(frame)),
    ...viewActions(frame),
    ...(frame.note === null ? [] : noteActions(frame.note, frame)),
    ...pageActions(frame),
  ];
}
