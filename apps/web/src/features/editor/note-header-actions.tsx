import { PublishDialog } from '../publishing/publish-dialog-entry.tsx';
import { ShareNoteDialog } from '../share-note/share-note-dialog-entry.tsx';
import { MoveItemsDialog } from '../folders/folders.tsx';
/**
 * The actions of the note route, in the frame header.
 *
 * The header is the context of the route: where a person is, then what they
 * can do here. The note route puts one control there, the note menu, and
 * History and Publish are rows of it. The note surface itself keeps no control,
 * so the text and the word count stay one page.
 *
 * `lib/note-menu.ts` decides which rows the menu holds and in what order, so
 * the order is a rule a unit test reads and not a shape of this JSX. This
 * file turns one row into its handler and its glyph.
 *
 * Actions shared with the command palette run the same functions. Each row
 * draws the one glyph of its action from `shell/every-action-icon.tsx`, so the
 * menu, the palette and the sidebar cannot show three marks for one thing.
 */
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  buttonClassName,
  Menu,
  MoreIcon,
  Pill,
  type MenuItem,
} from '@tidynotebook/ui';
import { SaveProblemControl } from './save-problem.tsx';
import { NoteWordCount } from './note-word-count.tsx';
import { useDailyNeighbours } from '../daily-notes/use-daily-neighbours.ts';
import { everyActionIcon } from '../../shell/every-action-icon.tsx';
import { useFavourites } from '../../shell/favourites-context.ts';
import { HeaderActions } from '../../shell/header-slot.tsx';
import {
  noteMenuRows,
  noteTrashRow,
  type NoteMenuAction,
} from '../../lib/note-menu.ts';

/** What the open note can do, as the header offers it. */
export type NoteHeaderActionsProps = {
  readonly workspaceId: string;
  readonly readOnly?: boolean;
  /**
   * The note takes no input until a check of the local copy ends. The menu
   * offers what a reader can do, and says nothing of a role.
   */
  readonly updating?: boolean;
  readonly presence?: ReactNode;
  readonly initialText: string;
  readonly onCopyText: () => void;
  readonly onCopyLink: () => void;
  readonly fileId: string;
  /** Moves the caret into the note name, so the person can write a new one. */
  readonly onRename: () => void;
  readonly onMoveToFolder: (() => void) | undefined;
  readonly onDuplicate: () => void;
  readonly onAttachImage: () => void;
  readonly onExport: () => void;
  readonly onExportHtml: () => void;
  readonly onPrint: () => void;
  readonly onShare: (() => void) | null;
  readonly onPublish: (() => void) | undefined;
  readonly onDelete: () => void;
};

/**
 * The trigger of the note menu.
 *
 * It keeps its touch target and draws a smaller surface inside it, as every
 * other compact control of the product does.
 */
const noteMenuTriggerClassName = buttonClassName({
  variant: 'ghost',
  size: 'compact',
  iconOnly: true,
  compact: true,
  className: 'shrink-0',
});

/** The note menu of the open note, in the frame header. */
export function NoteHeaderActions({
  workspaceId,
  readOnly = false,
  updating = false,
  presence,
  initialText,
  fileId,
  onRename,
  onCopyText,
  onCopyLink,
  onMoveToFolder,
  onDuplicate,
  onAttachImage,
  onExport,
  onExportHtml,
  onPrint,
  onShare,
  onPublish,
  onDelete,
}: NoteHeaderActionsProps): ReactNode {
  const navigate = useNavigate();
  const favourites = useFavourites();
  const days = useDailyNeighbours(fileId);
  const openNote = (id: string | null) => {
    if (id !== null) void navigate(`/w/${workspaceId}/notes/${id}`);
  };
  const favourite = [{ kind: 'note', fileId }] as const;

  const run: Readonly<Partial<Record<NoteMenuAction, () => void>>> = {
    'previous-day': () => openNote(days.previous),
    'next-day': () => openNote(days.next),
    history: () => {
      void navigate(`/w/${workspaceId}/notes/${fileId}/history`);
    },
    favourite: () => favourites.toggle(favourite),
    share: () => onShare?.(),
    publish: () => onPublish?.(),
    rename: onRename,
    move: () => onMoveToFolder?.(),
    duplicate: onDuplicate,
    'copy-link': onCopyLink,
    'copy-markdown': onCopyText,
    'attach-image': onAttachImage,
    export: onExport,
    'export-html': onExportHtml,
    print: onPrint,
    'move-to-trash': onDelete,
  };

  const items: MenuItem[] = noteMenuRows({
    canMove: onMoveToFolder !== undefined,
    canPublish: onPublish !== undefined,
    canShare: onShare !== null,
    favourite: favourites.holds(favourite),
    hasPreviousDay: days.previous !== null,
    hasNextDay: days.next !== null,
  }).flatMap((row) => {
    if (
      (readOnly || updating) &&
      row.id !== 'previous-day' &&
      row.id !== 'next-day' &&
      row.id !== 'history' &&
      row.id !== 'favourite' &&
      row.id !== 'export' &&
      row.id !== 'export-html' &&
      row.id !== 'share' &&
      row.id !== 'print' &&
      row.id !== 'copy-link' &&
      row.id !== 'copy-markdown'
    )
      return [];
    const onSelect = run[row.id];
    return onSelect === undefined
      ? []
      : [
          {
            ...row,
            icon: everyActionIcon(row.icon),
            onIntent: () => {
              if (row.id === 'publish') void PublishDialog.preload();
              if (row.id === 'share') void ShareNoteDialog.preload();
              if (row.id === 'move') void MoveItemsDialog.preload();
              if (row.id === 'history')
                void import('../history/history.tsx').catch(() => {});
            },
            onSelect,
          },
        ];
  });

  return (
    <HeaderActions>
      {presence}
      {readOnly ? (
        <Pill className="max-compact:hidden">View only</Pill>
      ) : (
        <SaveProblemControl workspaceId={workspaceId} onCopyText={onCopyText} />
      )}
      {/*
        Move to Trash is the one row that destroys something, so it takes the
        danger tone of the row recipe and stands in the pinned region under
        the separator, away from the row a person reaches for by mistake.
      */}
      <Menu
        label="Note actions"
        icon={<MoreIcon />}
        items={items}
        pinned={
          readOnly || updating
            ? []
            : [
                {
                  id: noteTrashRow.id,
                  label: noteTrashRow.label,
                  icon: everyActionIcon(noteTrashRow.icon),
                  danger: true,
                  onSelect: onDelete,
                },
              ]
        }
        information={<NoteWordCount initialText={initialText} menu />}
        phoneSheet
        fitViewportHeight
        triggerClassName={noteMenuTriggerClassName}
        compact
      />
    </HeaderActions>
  );
}
