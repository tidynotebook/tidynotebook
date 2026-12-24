import { useTasks } from '../features/tasks/use-tasks.ts';
import {
  CommandFrame,
  CommandGroupLabel,
  CommandList,
  CommandMessage,
  CommandResults,
  Dialog,
  useCommandSheet,
} from '@tidynotebook/ui';

/**
 * The one command palette of the application.
 *
 * `Cmd or Ctrl + P` opens it, and `Cmd or Ctrl + O` stays as an alias for
 * the people who learned it. There is no second search surface: the header
 * affordance opens this same dialog at every width, so a phone can search.
 *
 * An empty query lists the notes that a person opened last and then every
 * action, so Enter in a new palette goes back to the note before. A query
 * lists the actions that match, so a long list of notes never hides them,
 * then the notes whose name matches, then the notes whose text matches, then
 * the tasks. The list is one `listbox`; the input keeps focus and points at
 * the highlighted row with `aria-activedescendant`.
 *
 * A keystroke filters the actions, the names and the tasks at once, in the
 * render of that key. The text of the notes is searched in a worker that
 * holds the notes of the device, so a keystroke posts only the query, and the
 * server is asked after a short pause, with the older request cancelled.
 *
 * A content match shows the part of the note that matched. The excerpt is a
 * list of plain parts, so the marked words are real elements and no markup
 * from a note is ever put into the page.
 *
 * Every row reads `rowClassName`, the one recipe of a row, with a steady
 * weight, so the mark that follows the pointer never moves the rows. Every
 * action
 * carries the glyph it carries in the sidebar and in the menus, from
 * `./action-icons.tsx`. The folder path distinguishes notes with the same name.
 *
 * An action with a second step, such as Insert from template, does not
 * close the palette: the one list turns into the choices of that action,
 * with the same search field and the same keys. Backspace in an empty field
 * goes back to the actions, and Escape closes the palette. Tab on a note
 * opens such a step as well, with what a person can do with the note.
 */
import {
  Fragment,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate, useParams } from 'react-router';
import { countBucket } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';

import { paletteActions, type PaletteFrame } from './palette-actions.ts';
import { PaletteField, PaletteStatus, StepState } from './palette-parts.tsx';
import { PaletteRow, type Row } from './palette-row.tsx';
import {
  activeRowIndex,
  pickAnnouncement,
  type PaletteNote,
} from '../lib/palette-items.ts';

import { track } from '../lib/product-analytics.ts';
import { closeLoadedDeviceSearch } from './use-palette-search.ts';
import { usePaletteNote } from './use-palette-note.ts';
import { groupLabel } from './use-palette-rows.ts';
import { usePaletteList } from './use-palette-list.ts';

/** What the palette passes to the body of its open dialog. */
type PaletteProps = {
  readonly notes: readonly PaletteNote[];
  readonly store: LocalStore | null;
  readonly accountId: string | null;
  readonly frame: PaletteFrame;
};

/**
 * The command palette dialog.
 *
 * The body of the dialog mounts when the palette opens and goes when it
 * closes, so every open starts with an empty field, the first row chosen and
 * the list of actions, and no row of an earlier open can answer a fast Enter.
 * The work a person chose stays here, because it runs after the body is gone.
 */
export function CommandPalette({
  open,
  onOpenChange,
  ...props
}: PaletteProps & {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): ReactNode {
  // The work a person chose. It runs once the dialog has closed, and not in
  // the press that chose it. The dialog makes the page inert while it is open
  // and gives the focus back to what opened it as it closes, so an action
  // that ran inside the dialog could not take the focus: a format action lost
  // the caret of the note, a dialog that an action opened lost its field, and
  // a template went nowhere. React runs the clean up of the dialog that
  // closes before the effects of the same commit, so this effect runs on a
  // page that is live again, with the focus back where it was.
  const [chosen, setChosen] = useState<{ readonly run: () => void } | null>(
    null,
  );
  useEffect(() => {
    if (open || chosen === null) return;
    setChosen(null);
    chosen.run();
  }, [open, chosen]);

  // The notes of the device stay in the worker only while the shell that
  // owns the palette lives for one account, so a sign out or a switch of
  // account leaves no text of a note behind.
  const { accountId } = props;
  useEffect(
    () => () => {
      closeLoadedDeviceSearch();
    },
    [accountId],
  );

  if (!open) return null;
  return (
    <Dialog
      open
      onClose={() => onOpenChange(false)}
      title="Search notes, tasks, and actions"
      titleId="command-palette-title"
      hideTitle
      width="command"
    >
      <PaletteDialog
        {...props}
        onClose={() => onOpenChange(false)}
        closeThen={(work) => {
          setChosen({ run: work });
          onOpenChange(false);
        }}
      />
    </Dialog>
  );
}

/** What an empty list of results says. */
function emptyResults(
  typed: boolean,
  rows: readonly Row[],
  filterHint: string | null,
): string {
  if (filterHint !== null && rows.length === 0) return filterHint;
  if (!typed)
    return rows.length === 0 ? 'No notes or actions are available.' : '';
  return rows.some((row) => row.kind !== 'action')
    ? ''
    : 'No notes or tasks match.';
}

/** What Enter does with a row. */
function verbOf(row: Row | undefined): string {
  if (row?.kind === 'filter') return 'Complete';
  return row?.kind === 'action' ? 'Run' : 'Open';
}

/** What the palette says about its search, under the list. */
function searchStatus({
  typed,
  searching,
  offline,
  deviceOnly,
  tasksFailed,
}: {
  readonly typed: boolean;
  readonly searching: boolean;
  readonly offline: boolean;
  readonly deviceOnly: boolean;
  readonly tasksFailed: boolean;
}): string {
  if (searching) return 'Searching...';
  if (!typed) return '';
  if (offline) return 'Offline. Results from this device.';
  if (deviceOnly) return 'Results from this device.';
  return tasksFailed ? 'Tasks could not be read from this device.' : '';
}

/** Reports one search when the palette closes, and never the query itself. */
function useSearchReport(
  searched: boolean,
  pending: boolean,
  rows: readonly Row[],
): void {
  const found = useRef<number | null>(null);
  useEffect(() => {
    if (!searched) found.current = null;
    else if (!pending)
      found.current = rows.filter((row) => row.kind === 'note').length;
  }, [searched, pending, rows]);
  useEffect(
    () => () => {
      if (found.current !== null)
        track('search.performed', { results: countBucket(found.current) });
    },
    [],
  );
}

/** The mark of a list: the row a person chose, or the first good row. */
function markOf(list: readonly Row[], chosen: string | null): number {
  // A suggested task needs a selection before Enter can open it, so the mark
  // starts on the first row that is not a suggestion.
  return activeRowIndex(
    list.findIndex((row) => row.id === chosen),
    list.length,
    list.findIndex((row) => row.kind !== 'action' || row.suggested !== true),
  );
}

/** The open palette: its field, its one list and its keys. */
function PaletteDialog({
  notes,
  store,
  accountId,
  frame,
  closeThen,
  onClose,
}: PaletteProps & {
  readonly onClose: () => void;
  /** Closes the palette and then runs the work, on the live page. */
  readonly closeThen: (work: () => void) => void;
}): ReactNode {
  const sheet = useCommandSheet();
  const navigate = useNavigate();
  const { fileId: openFileId = null } = useParams();
  const { workspaceId, taskList } = frame;
  const tasks = useTasks(workspaceId);
  const actions = useMemo(() => paletteActions(frame), [frame]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const [query, setQuery] = useState('');
  // The field shows each key at once; the list follows in a render that a
  // newer key can interrupt, so a large workspace never holds a key back.
  const listQuery = useDeferredValue(query);
  // The title of a new task is what the field shows, not what the list shows.
  const taskTitle =
    query.trim().toLowerCase() === 'add task' ? '' : query.trim();
  const [selected, setSelected] = useState<string | null>(null);
  // The action whose choices the palette lists, by its identifier, so the
  // step reads the newest choices of that action at every render: the list
  // can still be loading when the step opens.
  const [stepId, setStepId] = useState<string | null>(null);
  const stepAction = actions.find((action) => action.id === stepId) ?? null;
  const step = stepAction?.pick ?? null;
  // The choices are built once for each step that opens, and again only when
  // the action gives new ones.
  const stepChoices = useMemo(() => step?.choices() ?? null, [step]);
  const note = usePaletteNote({
    store,
    accountId,
    frame,
    closeThen,
    onClose,
    setQuery,
  });
  const inStep = step !== null || note.step !== null;
  const { rows, build, content, filterHint } = usePaletteList({
    query: listQuery,
    inStep,
    store,
    accountId,
    notes,
    openFileId,
    actions,
    choices: stepChoices,
    noteStep: note.step,
    tasks,
    workspaceId,
  });
  const typed = listQuery.trim() !== '';
  useSearchReport(!inStep && typed, content.pending, rows);

  const stepLabel = stepAction?.label ?? note.step?.label;
  useEffect(() => {
    setSelected(null);
  }, [listQuery, stepLabel]);

  // A step that starts with a name, such as Rename, selects it, so the first
  // key replaces it.
  useEffect(() => {
    if (note.step?.names === true) inputRef.current?.select();
  }, [note.step?.names]);

  // An action that leaves while its step is open, such as the actions of a
  // note that closed, takes the palette back to the list of actions.
  useEffect(() => {
    if (stepId !== null && step === null) setStepId(null);
  }, [stepId, step]);

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [selected, rows]);

  const fill = (text: string, nextStep: string | null = null): void => {
    setStepId(nextStep);
    setQuery(text);
    inputRef.current?.focus();
  };
  const run = (row: Row | undefined): void => {
    if (row === undefined) return;
    if (row.kind === 'task') {
      closeThen(() => void navigate(row.to));
      return;
    }
    if (row.kind === 'note') {
      const { fileId } = row.match;
      closeThen(() => void navigate(`/w/${workspaceId}/notes/${fileId}`));
      return;
    }
    if (row.kind === 'filter') {
      fill(row.choice.query);
      return;
    }
    if (row.kind === 'choice') {
      const { id } = row.choice;
      if (step?.fillsField === true) fill(id);
      else if (step !== null) closeThen(() => step.choose(id));
      return;
    }
    const { action } = row;
    if (action.pick !== undefined) {
      // The palette stays open and lists the choices of the action.
      fill('', action.id);
    } else if (note.step !== null) {
      // An action of a note closes the palette itself, when it does.
      action.run();
      inputRef.current?.focus();
    } else if (action.id === 'add-task' && taskTitle) {
      const title = encodeURIComponent(taskTitle);
      closeThen(
        () =>
          void navigate(
            `/w/${workspaceId}/tasks/${taskList ?? 'inbox'}?add=1&title=${title}`,
          ),
      );
    } else closeThen(action.run);
  };
  const more = (row: Row | undefined): boolean => {
    if (row?.kind === 'filter') {
      run(row);
      return true;
    }
    if (row?.kind !== 'note') return false;
    note.list(row.match);
    inputRef.current?.focus();
    return true;
  };
  // The rows keep one handler for the whole open, so a row that did not
  // change does not render again; the handler reads the newest one.
  const newest = useRef({ run, more });
  newest.current = { run, more };
  const onRun = useCallback((row: Row) => newest.current.run(row), []);
  const onMore = useCallback((row: Row) => void newest.current.more(row), []);

  const active = markOf(rows, selected);
  const marked = rows[active];
  const select = (index: number): void => setSelected(rows[index]?.id ?? null);
  // A fast key can come before the list follows the field; it acts on a row
  // of the query that the field shows.
  const aimed = (): Row | undefined => {
    if (query === listQuery) return marked;
    const current = build(query, []);
    return current[markOf(current, null)];
  };
  const back = (): void => {
    setStepId(null);
    note.back();
  };

  const searching =
    !inStep &&
    (content.pending ||
      (typed && tasks.role !== null && tasks.loading && !tasks.failed));
  const emptyMessage =
    inStep || searching ? '' : emptyResults(typed, rows, filterHint);
  const announcement =
    step === null || stepAction === null || stepChoices === null
      ? (note.step?.label ?? '')
      : pickAnnouncement(stepAction.label, step, stepChoices, rows.length);
  const placeholder =
    step?.placeholder ??
    note.step?.placeholder ??
    'Search notes, tasks, and actions';

  return (
    <CommandFrame>
      <PaletteField
        inputRef={inputRef}
        query={query}
        onQuery={(next) => {
          note.clearMessage();
          setQuery(next);
        }}
        placeholder={placeholder}
        expanded={rows.length > 0}
        activeId={marked?.id}
        keys={{
          move: (by) =>
            select(
              rows.length === 0 ? 0 : (active + by + rows.length) % rows.length,
            ),
          moveToEnd: (end) => select(end === 'first' ? 0 : rows.length - 1),
          run: () => run(aimed()),
          runInTab: () => {
            const row = aimed();
            if (row?.kind === 'note') note.openTab(row.match);
            else run(row);
          },
          more: () => more(aimed()),
          back: inStep ? back : null,
        }}
        onClose={onClose}
      />
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <CommandResults>
        {stepChoices?.status === 'ready' && stepChoices.notice !== null ? (
          <CommandMessage>{stepChoices.notice}</CommandMessage>
        ) : null}
        {note.message === '' ? null : (
          <CommandMessage role="status">{note.message}</CommandMessage>
        )}
        <CommandList
          ref={listRef}
          id="command-palette-list"
          data-query={listQuery}
          role="listbox"
          aria-label={stepLabel ?? 'Results'}
        >
          {rows.map((row, index) => {
            const label = groupLabel(row, rows[index - 1], stepLabel, !typed);
            return (
              <Fragment key={row.id}>
                {label === null ? null : (
                  <CommandGroupLabel first={index === 0}>
                    {label}
                  </CommandGroupLabel>
                )}
                <PaletteRow
                  row={row}
                  active={index === active}
                  sheet={sheet}
                  taskTitle={row.kind === 'action' ? taskTitle : ''}
                  onSelect={setSelected}
                  onRun={onRun}
                  onMore={onMore}
                />
              </Fragment>
            );
          })}
        </CommandList>
        {emptyMessage === '' ? null : (
          <CommandMessage role="status">{emptyMessage}</CommandMessage>
        )}
        {note.step !== null && rows.length === 0 ? (
          <CommandMessage>{note.step.noMatch}</CommandMessage>
        ) : null}
        {step === null || stepChoices === null ? null : (
          <StepState
            action={stepAction}
            step={step}
            choices={stepChoices}
            matches={rows.length}
            onFill={closeThen}
          />
        )}
      </CommandResults>
      <PaletteStatus
        status={searchStatus({
          typed: typed && !inStep,
          searching,
          offline: content.offline,
          deviceOnly: content.deviceOnly,
          tasksFailed: tasks.failed,
        })}
        verb={note.step?.verb ?? verbOf(marked)}
        onNote={marked?.kind === 'note'}
        inStep={inStep}
      />
    </CommandFrame>
  );
}
