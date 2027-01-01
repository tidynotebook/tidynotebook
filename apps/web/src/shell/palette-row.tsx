import { memo, type ReactNode } from 'react';
import {
  CalendarDayIcon,
  FileTextIcon,
  FilterIcon,
  FolderIcon,
  HashIcon,
  IconButton,
  MoreIcon,
  rowClassName,
  SearchIcon,
  TaskListIcon,
} from '@tidynotebook/ui';
import {
  paletteNoteLabel,
  type NoteMatch,
  type PaletteAction,
  type PaletteChoice,
} from '../lib/palette-items.ts';
import type { FilterChoice } from '../lib/palette-filters.ts';
import { everyActionIcon } from './every-action-icon.tsx';
import { KeyHint } from './key-hint.tsx';

/** One row of the rendered list. */
export type Row =
  | {
      readonly kind: 'task';
      readonly id: string;
      readonly to: string;
      readonly due: string;
      readonly title: string;
      readonly excerpt: string;
    }
  | { readonly kind: 'note'; readonly id: string; readonly match: NoteMatch }
  | {
      /** The way to the page with every note of the search. */
      readonly kind: 'page';
      readonly id: string;
      readonly to: string;
    }
  | {
      readonly kind: 'action';
      readonly id: string;
      readonly action: PaletteAction;
      /** Enter runs this row only after a person marked it. */
      readonly suggested?: true;
    }
  | {
      readonly kind: 'filter';
      readonly id: string;
      readonly choice: FilterChoice;
    }
  | {
      readonly kind: 'choice';
      readonly id: string;
      readonly choice: PaletteChoice;
    };

const filterIcons = {
  in: FolderIcon,
  tag: HashIcon,
  has: FilterIcon,
  is: TaskListIcon,
  before: CalendarDayIcon,
  after: CalendarDayIcon,
} as const;

function RowGlyph({ row }: { readonly row: Row }): ReactNode {
  if (row.kind === 'action') return everyActionIcon(row.action.icon);
  if (row.kind === 'task') return <TaskListIcon />;
  if (row.kind === 'page') return <SearchIcon />;
  if (row.kind !== 'filter') return <FileTextIcon />;
  const Icon = filterIcons[row.choice.name];
  return <Icon />;
}

function NoteResult({ match, sheet }: { match: NoteMatch; sheet: boolean }) {
  const { name, folder } = paletteNoteLabel(match.path);
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{name}</span>
        {folder !== null && (
          <span
            className={`truncate text-secondary text-muted ${sheet ? '' : 'md:hidden'}`}
          >
            {folder}
          </span>
        )}
        {match.excerpt !== null && (
          <span className="truncate text-secondary text-muted">
            {match.excerpt.map((part, index) =>
              part.marked ? (
                <mark
                  key={index}
                  className="bg-transparent text-label text-accent"
                >
                  {part.text}
                </mark>
              ) : (
                <span key={index}>{part.text}</span>
              ),
            )}
          </span>
        )}
      </span>
      {folder !== null && !sheet && (
        <span className="hidden max-w-1/3 shrink-0 truncate text-secondary text-muted md:inline">
          {folder}
        </span>
      )}
    </>
  );
}

/**
 * One option of the list. It renders again only when its own row or its
 * mark changes, so a move of the mark renders two rows and not the list.
 */
export const PaletteRow = memo(function PaletteRow({
  row,
  active,
  sheet,
  taskTitle,
  onSelect,
  onRun,
  onMore,
}: {
  readonly row: Row;
  readonly active: boolean;
  readonly sheet: boolean;
  readonly taskTitle: string;
  readonly onSelect: (id: string) => void;
  readonly onRun: (row: Row) => void;
  /** Lists what the palette can do with the note of the row. */
  readonly onMore: (row: Row) => void;
}): ReactNode {
  return (
    <li
      id={row.id}
      role="option"
      aria-selected={active}
      className={rowClassName({ selected: active, steadyWeight: true })}
      // A move of the pointer chooses the row, and not its arrival: a list
      // that scrolls under a still pointer must not take the mark from the
      // arrow keys.
      onMouseMove={active ? undefined : () => onSelect(row.id)}
      onMouseDown={(event): void => {
        event.preventDefault();
        onRun(row);
      }}
    >
      <span
        className="inline-flex shrink-0 items-center text-muted"
        aria-hidden="true"
      >
        <RowGlyph row={row} />
      </span>
      {row.kind === 'task' ? (
        <>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate">{row.title}</span>
            {row.excerpt && (
              <span className="truncate text-secondary text-muted">
                {row.excerpt}
              </span>
            )}
          </span>
          {row.due && (
            <span className="shrink-0 text-secondary text-muted">
              {row.due}
            </span>
          )}
        </>
      ) : row.kind === 'choice' || row.kind === 'filter' ? (
        <>
          <span className="min-w-0 flex-1 truncate">{row.choice.label}</span>
          {row.choice.detail === null ? null : (
            <span className="shrink-0 truncate text-secondary text-muted">
              {row.choice.detail}
            </span>
          )}
        </>
      ) : row.kind === 'page' ? (
        <span className="min-w-0 flex-1 truncate">
          Show all notes and places
        </span>
      ) : row.kind === 'note' ? (
        <>
          <NoteResult match={row.match} sheet={sheet} />
          {/* Tab does the same, so a screen reader reads one option. */}
          <IconButton
            size="row"
            tabIndex={-1}
            aria-hidden="true"
            label="More actions"
            className={active || sheet ? '' : 'invisible'}
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onMore(row);
            }}
            glyph={<MoreIcon className="text-muted" />}
          />
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate">
            {row.action.id === 'add-task' && taskTitle
              ? 'Add task: ' + taskTitle
              : row.action.label}
          </span>
          {row.action.keys === undefined ? null : (
            <span className="shrink-0">
              <KeyHint keys={row.action.keys} />
            </span>
          )}
        </>
      )}
    </li>
  );
});
