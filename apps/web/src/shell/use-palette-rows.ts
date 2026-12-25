/** The rows that the palette lists for the text of its field. */
import { useCallback, useMemo } from 'react';
import { deadlineLabel } from '../features/tasks/date-labels.ts';
import { taskDeadlineList } from '../features/tasks/lists.ts';
import type { useTasks } from '../features/tasks/use-tasks.ts';
import {
  activeRowIndex,
  rankChoices,
  rankNotes,
  rankTasks,
  type NoteMatch,
  type PaletteAction,
  type PaletteChoices,
  type PaletteHit,
  type PaletteNote,
} from '../lib/palette-items.ts';
import {
  rankActions,
  recentNotes,
  type RankedActions,
} from '../lib/palette-ranking.ts';
import { filterChoices } from '../lib/palette-filters.ts';
import { readFilters, type NoteSignals } from '@tidynotebook/core';
import type { TagNotes } from '@tidynotebook/sync';
import type { Row } from './palette-row.tsx';
import { searchAddress } from '../lib/search-address.ts';
import type { PaletteNoteStep } from './use-palette-note.ts';

/** How many notes the list can hold at once. */
const noteLimit = 12;

/** How many notes the list offers before a query. */
const recentLimit = 6;

const actionRow = (action: PaletteAction): Row => ({
  kind: 'action',
  id: `palette-action-${action.id}`,
  action,
});

const noteRow = (match: NoteMatch): Row => ({
  kind: 'note',
  id: `palette-note-${match.fileId}`,
  match,
});

/** The label of the group that a row starts, or `null`. */
export function groupLabel(
  row: Row,
  previous: Row | undefined,
  stepLabel: string | undefined,
  /** True before a query, when the list holds the notes to return to. */
  recent: boolean,
): string | null {
  if (previous?.kind === row.kind) return null;
  if (row.kind === 'action') return stepLabel ?? 'Actions';
  if (row.kind === 'note') return recent ? 'Recent notes' : 'Notes';
  if (row.kind === 'task') return 'Tasks';
  if (row.kind === 'filter')
    return row.choice.name === 'in'
      ? 'Folders'
      : row.choice.name === 'tag'
        ? 'Tags'
        : 'Filters';
  return stepLabel ?? null;
}

/** The rows of the actions that answer a query. */
export const actionRowsOf = ({
  actions,
  sure,
}: RankedActions): readonly Row[] =>
  actions.map((action) => ({
    kind: 'action',
    id: `palette-action-${action.id}`,
    action,
    ...(sure && action.careful !== true ? {} : { suggested: true }),
  }));

/** The mark of a list: the row a person chose, or the first good row. */
export function markOf(list: readonly Row[], chosen: string | null): number {
  // A suggestion needs a selection before Enter can run it, so the mark starts
  // on the first row that is not one.
  return activeRowIndex(
    list.findIndex((row) => row.id === chosen),
    list.length,
    list.findIndex((row) => row.kind !== 'action' || row.suggested !== true),
  );
}

export function usePaletteRows({
  query,
  hits,
  tags,
  notes,
  signals,
  openFileId,
  actions,
  choices,
  noteStep,
  tasks,
  workspaceId,
}: {
  readonly query: string;
  readonly hits: readonly PaletteHit[];
  readonly tags: readonly TagNotes[];
  readonly notes: readonly PaletteNote[];
  readonly signals: ReadonlyMap<string, NoteSignals>;
  readonly openFileId: string | null;
  readonly actions: readonly PaletteAction[];
  /** The choices of the open step of an action, or `null`. */
  readonly choices: PaletteChoices | null;
  /** The step that acts on one note, or `null`. */
  readonly noteStep: PaletteNoteStep | null;
  readonly tasks: ReturnType<typeof useTasks>;
  readonly workspaceId: string;
}) {
  const { role, tasks: taskList, zoneOf } = tasks;
  const taskRows = useCallback(
    (text: string): readonly Row[] => {
      if (!role) return [];
      const now = Date.now();
      return rankTasks(text, taskList, noteLimit).map(
        ({ task, excerpt }): Row => {
          const zone = zoneOf(task);
          const list =
            task.state === 'completed'
              ? 'completed'
              : taskDeadlineList(task, now, zone);
          return {
            kind: 'task',
            id: 'palette-task-' + task.id,
            to: `/w/${workspaceId}/tasks/${list}/${encodeURIComponent(task.id)}`,
            title: task.title,
            excerpt,
            due: task.due ? deadlineLabel(task.due, now, zone) : '',
          };
        },
      );
    },
    [role, taskList, zoneOf, workspaceId],
  );

  const build = useCallback(
    (text: string, found: readonly PaletteHit[]): readonly Row[] => {
      if (noteStep !== null) {
        const offered = noteStep.actions(text);
        return (
          noteStep.names ? offered : rankActions(text, offered).actions
        ).map(actionRow);
      }
      if (choices !== null)
        return choices.status === 'ready'
          ? rankChoices(text, choices.choices).map((choice): Row => ({
              kind: 'choice',
              id: `palette-choice-${choice.id}`,
              choice,
            }))
          : [];
      if (text.trim() === '')
        return [
          ...recentNotes(notes, signals, openFileId, recentLimit).map((note) =>
            noteRow({ fileId: note.fileId, path: note.path, excerpt: null }),
          ),
          ...actions.map(actionRow),
        ];
      const typing = filterChoices(text, notes, tags);
      const filterRows = (typing?.choices ?? []).map((choice): Row => ({
        kind: 'filter',
        id: `palette-filter-${encodeURIComponent(choice.label)}`,
        choice,
      }));
      const matches = rankNotes(text, notes, found, noteLimit, signals);
      const noteRows: readonly Row[] =
        matches.length === 0
          ? []
          : [
              ...matches.map(noteRow),
              {
                kind: 'page',
                id: 'palette-search-page',
                to: searchAddress(workspaceId, { query: text, sort: 'match' }),
              },
            ];
      const { text: words, filters } = readFilters(text);
      // A filter asks for notes, so no action and no task answers it.
      if (filters.length > 0 || words === '')
        return typing?.exact === true
          ? [...noteRows, ...filterRows]
          : [...filterRows, ...noteRows];
      const ranked = rankActions(words, actions);
      const actionRows = actionRowsOf(ranked);
      const addTask = actions.find((action) => action.id === 'add-task');
      const suggestion: readonly Row[] =
        addTask === undefined || ranked.actions.includes(addTask)
          ? []
          : [
              {
                kind: 'action',
                id: 'palette-action-add-task',
                action: addTask,
                suggested: true,
              },
            ];
      return ranked.sure
        ? [
            ...filterRows,
            ...actionRows,
            ...suggestion,
            ...noteRows,
            ...taskRows(words),
          ]
        : [
            ...filterRows,
            ...suggestion,
            ...noteRows,
            ...taskRows(words),
            ...actionRows,
          ];
    },
    [
      noteStep,
      choices,
      notes,
      tags,
      signals,
      openFileId,
      actions,
      taskRows,
      workspaceId,
    ],
  );
  const rows = useMemo(() => build(query, hits), [build, query, hits]);
  return { rows, build };
}
