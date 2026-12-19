import { deadlineLabel } from '../features/tasks/task-facts.tsx';
import { useTasks } from '../features/tasks/use-tasks.ts';
import { taskDeadlineList } from '../features/tasks/lists.ts';
import {
  bareFieldClassName,
  Button,
  CommandFooter,
  CommandFrame,
  CommandGroupLabel,
  CommandHeader,
  CommandList,
  CommandMessage,
  CommandResults,
  commandLayoutClasses,
  Dialog,
  DialogClose,
  EmptyState,
  FileTextIcon,
  Inline,
  Inset,
  LoadingState,
  Notice,
  rowClassName,
  SearchIcon,
  TaskListIcon,
  useCommandSheet,
} from '@tidynotebook/ui';

/**
 * The one command palette of the application.
 *
 * `Cmd or Ctrl + P` opens it, and `Cmd or Ctrl + O` stays as an alias for
 * the people who learned it. There is no second search surface: the header
 * affordance opens this same dialog at every width, so a phone can search.
 *
 * Actions come first, so a long list of notes never hides them. An empty
 * query lists the first actions and the notes that changed last. A query
 * lists the actions that match, then the notes whose name matches, then the
 * notes whose text matches, then the tasks. The list is one `listbox`; the
 * input keeps focus and points at the highlighted row with
 * `aria-activedescendant`.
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
 * `./action-icons.tsx` (decision 0065). The folder path distinguishes notes
 * with the same name.
 *
 * An action with a second step, such as Insert from template, does not
 * close the palette: the one list turns into the choices of that action,
 * with the same search field and the same keys (record 0149). Backspace in
 * an empty field goes back to the actions, and Escape closes the palette.
 */
import {
  Fragment,
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate, useParams } from 'react-router';
import { searchFiles as searchRemote } from '@tidynotebook/api-client';
import { countBucket } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';

import { actionIcon, emptyStateIcon } from './action-icons.tsx';
import { KeyHint } from './key-hint.tsx';
import {
  activeRowIndex,
  searchContent,
  paletteNoteLabel,
  pickAnnouncement,
  rankActions,
  rankChoices,
  rankNotes,
  rankTasks,
  shownHits,
  type NoteMatch,
  type PaletteAction,
  type PaletteChoice,
  type PaletteHit,
  type PaletteNote,
} from '../lib/palette-items.ts';

import {
  currentContentSearch,
  startContentSearch,
  type ContentSearchAnswer,
} from '../lib/content-search-state.ts';
import { track } from '../lib/product-analytics.ts';

/**
 * The search of the device reads the plain text of each note through the
 * Markdown parser, which the first screen does not need, so it loads with
 * the first open of the palette (record 0177).
 */
let deviceSearch: Promise<typeof import('./device-search.ts')> | null = null;
function loadDeviceSearch(): Promise<typeof import('./device-search.ts')> {
  deviceSearch ??= import('./device-search.ts');
  return deviceSearch;
}

/** How many notes the list can hold at once. */
const noteLimit = 12;

/** How many actions an empty query lists above the recent notes. */
const emptyActionLimit = 6;

/**
 * How long the palette waits after a keystroke before it asks the server.
 * The device answers at once; the pause only spares the server a request
 * for each key of a word.
 */
const serverDelayMs = 150;

/** Resolves after `ms`, or rejects when the signal aborts first. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** One row of the rendered list. */
type Row =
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
      readonly kind: 'action';
      readonly id: string;
      readonly action: PaletteAction;
      readonly suggested?: true;
    }
  | {
      readonly kind: 'choice';
      readonly id: string;
      readonly choice: PaletteChoice;
    };

/** Reads the content matches of one query from this device and the server. */
function useContentHits(
  query: string,
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
  notes: readonly PaletteNote[],
): {
  readonly hits: readonly PaletteHit[];
  readonly offline: boolean;
  readonly pending: boolean;
} {
  const known = useMemo(
    () => new Set(notes.map((note) => note.fileId)),
    [notes],
  );

  const request = useMemo(
    () => ({ query, store, accountId, workspaceId }),
    [query, store, accountId, workspaceId],
  );
  const [answer, setAnswer] = useState<ContentSearchAnswer | null>(null);
  /**
   * The last device answer of a request: false in `complete` when it can
   * lack a note, and the count of stale answers before it was asked.
   */
  const [device, setDevice] = useState<{
    readonly request: typeof request;
    readonly staleBefore: number;
    readonly complete: boolean;
  } | null>(null);
  /** The device hits of a request that a search after a stale answer found. */
  const [fresh, setFresh] = useState<{
    readonly request: typeof request;
    readonly hits: readonly PaletteHit[];
  } | null>(null);
  /** The server hits of a request. */
  const [remote, setRemote] = useState<{
    readonly request: typeof request;
    readonly hits: readonly PaletteHit[];
  } | null>(null);

  // While the palette is open, a change of a note reaches the worker at once,
  // also before the first key.
  useEffect(() => {
    if (store === null || accountId === null) return;
    let stop: (() => void) | null = null;
    let closed = false;
    void loadDeviceSearch().then((loaded) => {
      if (!closed) stop = loaded.onDeviceSearchStale(() => {});
    });
    return () => {
      closed = true;
      stop?.();
    };
  }, [store, accountId]);

  // When a device answer goes out of date, after the warm up or a change of
  // a note while the palette is open, only the device is asked again: the
  // server answer of the same request stays as it is.
  useEffect(() => {
    if (device?.request !== request) return;
    const controller = new AbortController();
    let stop: (() => void) | null = null;
    void loadDeviceSearch().then((loaded) => {
      if (controller.signal.aborted) return;
      const again = (): void => {
        stop?.();
        stop = null;
        const staleBefore = loaded.deviceSearchStaleCount();
        loaded.searchDevice(request.query.trim(), controller.signal).then(
          (answer) => {
            setFresh({ request, hits: answer.hits });
            setDevice({ request, staleBefore, complete: answer.complete });
          },
          () => {
            // A search that failed brings no newer answer, so the palette
            // stops waiting for one and listens for the next change.
            if (!controller.signal.aborted)
              setDevice({ request, staleBefore, complete: true });
          },
        );
      };
      if (loaded.deviceSearchStaleCount() !== device.staleBefore) again();
      else stop = loaded.onDeviceSearchStale(again);
    });
    return () => {
      controller.abort();
      stop?.();
    };
  }, [request, device]);

  useEffect(() => {
    const needle = query.trim();
    if (needle === '') return;
    const controller = new AbortController();
    const search = startContentSearch(
      request,
      (showEarly) =>
        searchContent(
          async () => {
            if (store === null || accountId === null) return [];
            const { searchDevice, deviceSearchStaleCount } =
              await loadDeviceSearch();
            const staleBefore = deviceSearchStaleCount();
            const answer = await searchDevice(needle, controller.signal);
            setDevice({ request, staleBefore, complete: answer.complete });
            return answer.hits;
          },
          navigator.onLine
            ? async () => {
                await pause(serverDelayMs, controller.signal);
                const result = await searchRemote({
                  path: { workspaceId },
                  query: { query: needle, limit: 50 },
                  signal: controller.signal,
                });
                const hits =
                  result.error !== undefined || result.data === undefined
                    ? []
                    : result.data.hits;
                if (!controller.signal.aborted) setRemote({ request, hits });
                return hits;
              }
            : null,
          showEarly,
        ),
      setAnswer,
    );
    void search.done;
    return () => {
      search.cancel();
      controller.abort();
    };
  }, [query, store, accountId, workspaceId, request]);

  const current = currentContentSearch(request, answer);
  const hits = useMemo(
    () =>
      shownHits(
        current?.hits ?? [],
        fresh?.request === request ? fresh.hits : null,
        remote?.request === request ? remote.hits : [],
        known,
      ),
    [current, fresh, remote, request, known],
  );
  return {
    hits,
    offline: current?.offline ?? false,
    pending:
      query.trim() !== '' &&
      (current === null ||
        answer?.pending === true ||
        (device?.request === request && !device.complete)),
  };
}

/** What the palette passes to the body of its open dialog. */
type PaletteProps = {
  readonly workspaceId: string;
  readonly notes: readonly PaletteNote[];
  readonly store: LocalStore | null;
  readonly accountId: string | null;
  /**
   * Reads the actions. The open palette reads them once, so the rows of a
   * note follow its state at the moment the palette opens.
   */
  readonly actions: () => readonly PaletteAction[];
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
      void deviceSearch?.then((loaded) => loaded.closeDeviceSearch());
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
const PaletteRow = memo(function PaletteRow({
  row,
  active,
  sheet,
  taskTitle,
  onSelect,
  onRun,
}: {
  readonly row: Row;
  readonly active: boolean;
  readonly sheet: boolean;
  readonly taskTitle: string;
  readonly onSelect: (id: string) => void;
  readonly onRun: (row: Row) => void;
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
        {row.kind === 'action' ? (
          actionIcon(row.action.icon)
        ) : row.kind === 'task' ? (
          <TaskListIcon />
        ) : (
          <FileTextIcon />
        )}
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
      ) : row.kind === 'choice' ? (
        <>
          <span className="min-w-0 flex-1 truncate">{row.choice.label}</span>
          {row.choice.detail === null ? null : (
            <span className="shrink-0 truncate text-secondary text-muted">
              {row.choice.detail}
            </span>
          )}
        </>
      ) : row.kind === 'note' ? (
        <NoteResult match={row.match} sheet={sheet} />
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

/** The label of the group that a row starts, or `null`. */
function groupLabel(
  row: Row,
  previous: Row | undefined,
  stepLabel: string | undefined,
): string | null {
  if (previous?.kind === row.kind) return null;
  if (row.kind === 'action') return 'Actions';
  if (row.kind === 'note') return 'Notes';
  if (row.kind === 'task') return 'Tasks';
  return stepLabel ?? null;
}

/** The open palette: its field, its one list and its keys. */
function PaletteDialog({
  workspaceId,
  notes,
  store,
  accountId,
  actions: readActions,
  closeThen,
  onClose,
}: PaletteProps & {
  readonly onClose: () => void;
  /** Closes the palette, then runs one piece of work. */
  readonly closeThen: (work: () => void) => void;
}): ReactNode {
  const sheet = useCommandSheet();
  const navigate = useNavigate();
  const { list } = useParams();
  const taskView = useTasks(workspaceId);
  const taskZoneOf = taskView.zoneOf;
  const actions = useMemo(() => readActions(), [readActions]);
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
  const stepAction =
    stepId === null
      ? null
      : (actions.find((action) => action.id === stepId) ?? null);
  const step = stepAction?.pick ?? null;
  // The choices are built once for each step that opens, and again only when
  // the action gives new ones.
  const stepChoices = useMemo(() => step?.choices() ?? null, [step]);
  const content = useContentHits(
    step === null ? listQuery : '',
    store,
    accountId,
    workspaceId,
    notes,
  );

  // The worker takes the notes that the changes of the device touched when
  // the palette opens, so a query copies no note and reads nothing from
  // storage.
  useEffect(() => {
    if (store === null || accountId === null) return;
    void loadDeviceSearch().then(({ prepareDeviceSearch }) =>
      prepareDeviceSearch({
        key: `${accountId}\u0000${workspaceId}`,
        accountId,
        workspaceId,
        subscribe: (listener) => store.subscribe(listener),
        read: (fileIds) =>
          store.listSearchFiles(accountId, workspaceId, false, fileIds),
      }).catch(() => {}),
    );
  }, [store, accountId, workspaceId]);

  const buildRows = useCallback(
    (text: string, hits: readonly PaletteHit[]): readonly Row[] => {
      if (stepChoices !== null)
        return stepChoices.status === 'ready'
          ? rankChoices(text, stepChoices.choices).map((choice): Row => ({
              kind: 'choice',
              id: `palette-choice-${choice.id}`,
              choice,
            }))
          : [];
      const title = text.trim();
      const matched = rankActions(text, actions);
      const actionRows = (
        title === '' ? matched.slice(0, emptyActionLimit) : matched
      ).map((action): Row => ({
        kind: 'action',
        id: `palette-action-${action.id}`,
        action,
      }));
      const addTask = actions.find((action) => action.id === 'add-task');
      if (
        title &&
        addTask &&
        !actionRows.some((row) => row.id === 'palette-action-add-task')
      ) {
        actionRows.push({
          kind: 'action',
          id: 'palette-action-add-task',
          action: addTask,
          suggested: true,
        });
      }
      const noteRows = rankNotes(text, notes, hits, noteLimit).map(
        (match): Row => ({
          kind: 'note',
          id: `palette-note-${match.fileId}`,
          match,
        }),
      );
      const now = Date.now();
      const taskRows = taskView.role
        ? rankTasks(text, taskView.tasks, noteLimit).map(
            ({ task, excerpt }): Row => {
              const zone = taskZoneOf(task);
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
          )
        : [];
      return [...actionRows, ...noteRows, ...taskRows];
    },
    [
      stepChoices,
      notes,
      actions,
      workspaceId,
      taskView.role,
      taskView.tasks,
      taskZoneOf,
    ],
  );
  const rows = useMemo(
    () => buildRows(listQuery, content.hits),
    [buildRows, listQuery, content.hits],
  );

  // The notes that the last finished search of this open found. The palette
  // reports one search when it closes, not one for each key, and never the
  // query itself.
  const found = useRef<number | null>(null);
  useEffect(() => {
    if (step !== null || listQuery.trim() === '') found.current = null;
    else if (!content.pending)
      found.current = rows.filter((row) => row.kind === 'note').length;
  }, [step, listQuery, content.pending, rows]);
  useEffect(
    () => () => {
      if (found.current !== null)
        track('search.performed', { results: countBucket(found.current) });
    },
    [],
  );

  useEffect(() => {
    setSelected(null);
  }, [listQuery, stepId]);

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

  const run = (row: Row | undefined): void => {
    if (row === undefined) return;
    if (row.kind === 'task') {
      closeThen(() => {
        void navigate(row.to);
      });
      return;
    }
    if (row.kind === 'note') {
      const fileId = row.match.fileId;
      closeThen(() => {
        void navigate(`/w/${workspaceId}/notes/${fileId}`);
      });
      return;
    }
    if (row.kind === 'choice') {
      const choose = step?.choose;
      const id = row.choice.id;
      if (choose !== undefined)
        closeThen(() => {
          choose(id);
        });
      return;
    }
    const { action } = row;
    if (action.id === 'add-task' && taskTitle) {
      closeThen(
        () =>
          void navigate(
            '/w/' +
              workspaceId +
              '/tasks/' +
              (list ?? 'inbox') +
              '?add=1&title=' +
              encodeURIComponent(taskTitle),
          ),
      );
      return;
    }
    if (action.pick !== undefined) {
      // The palette stays open and lists the choices of the action.
      setStepId(action.id);
      setQuery('');
      inputRef.current?.focus();
      return;
    }
    closeThen(action.run);
  };
  // The rows keep one handler for the whole open, so a row that did not
  // change does not render again; the handler reads the newest `run`.
  const runRef = useRef(run);
  runRef.current = run;
  const onRun = useCallback((row: Row) => runRef.current(row), []);

  // A suggested task needs a selection before Enter can open it, so the mark
  // starts on the first row that is not a suggestion.
  const markOf = (list: readonly Row[], chosen: string | null): number =>
    activeRowIndex(
      list.findIndex((row) => row.id === chosen),
      list.length,
      list.findIndex((row) => row.kind !== 'action' || row.suggested !== true),
    );
  const active = markOf(rows, selected);
  const activeId = rows[active]?.id;
  const select = (index: number): void => setSelected(rows[index]?.id ?? null);
  const hasMatches = rows.some(
    (row) => row.kind === 'note' || row.kind === 'task',
  );
  const placeholder = step?.placeholder ?? 'Search notes, tasks, and actions';
  const typed = listQuery.trim() !== '';
  const searching =
    content.pending ||
    (typed && taskView.role && taskView.loading && !taskView.failed);
  const status =
    step !== null
      ? ''
      : searching
        ? 'Searching...'
        : typed && content.offline
          ? 'Offline. Results from this device.'
          : typed && taskView.failed
            ? 'Tasks could not be read from this device.'
            : '';
  const emptyMessage =
    step !== null || searching
      ? ''
      : typed && !hasMatches
        ? 'No notes or tasks match.'
        : rows.length === 0
          ? 'No notes or actions are available.'
          : '';
  const announcement =
    step === null || stepAction === null || stepChoices === null
      ? ''
      : pickAnnouncement(stepAction.label, step, stepChoices, rows.length);

  return (
    <CommandFrame>
      <CommandHeader>
        <span className="inline-flex shrink-0 text-muted" aria-hidden="true">
          <SearchIcon />
        </span>
        <input
          ref={inputRef}
          type="text"
          className={`${bareFieldClassName()} ${commandLayoutClasses.field}`}
          value={query}
          placeholder={step === null && sheet ? 'Search' : placeholder}
          aria-label={placeholder}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={rows.length > 0}
          aria-controls="command-palette-list"
          aria-activedescendant={activeId}
          autoComplete="off"
          onChange={(event): void => setQuery(event.target.value)}
          onKeyDown={(event): void => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              select(rows.length === 0 ? 0 : (active + 1) % rows.length);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              select(active <= 0 ? rows.length - 1 : active - 1);
            } else if (
              (event.key === 'Home' || event.key === 'End') &&
              query === '' &&
              !event.shiftKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey
            ) {
              event.preventDefault();
              select(event.key === 'Home' ? 0 : rows.length - 1);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              // A fast Enter can come before the list follows the field; it
              // runs a row of the query that the field shows.
              if (query === listQuery) run(rows[active]);
              else {
                const current = buildRows(query, []);
                run(current[markOf(current, null)]);
              }
            } else if (
              event.key === 'Backspace' &&
              stepId !== null &&
              query === ''
            ) {
              event.preventDefault();
              setStepId(null);
            }
          }}
        />
        {sheet ? <DialogClose label="Close search" onClose={onClose} /> : null}
      </CommandHeader>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <CommandResults>
        {stepChoices?.status === 'ready' && stepChoices.notice !== null ? (
          <CommandMessage>{stepChoices.notice}</CommandMessage>
        ) : null}
        <CommandList
          ref={listRef}
          id="command-palette-list"
          data-query={listQuery}
          role="listbox"
          aria-label={stepAction?.label ?? 'Results'}
        >
          {rows.map((row, index) => {
            const label = groupLabel(row, rows[index - 1], stepAction?.label);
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
                />
              </Fragment>
            );
          })}
        </CommandList>
        {emptyMessage === '' ? null : (
          <CommandMessage role="status">{emptyMessage}</CommandMessage>
        )}
        {step === null || stepChoices === null ? null : stepChoices.status ===
            'loading' || stepChoices.status === 'unavailable' ? (
          <Inset padX={4} padY={2} as="div">
            {stepChoices.status === 'loading' ? (
              <LoadingState shape="list" rows={3} label={stepChoices.label} />
            ) : (
              <Notice tone="info" message={stepChoices.message} />
            )}
          </Inset>
        ) : stepChoices.choices.length === 0 ? (
          // A list that is not complete states so above and claims no empty
          // folder.
          stepChoices.notice !== null ? null : (
            <EmptyState
              icon={
                stepAction === null
                  ? undefined
                  : emptyStateIcon(stepAction.icon)
              }
              title={step.empty.title}
              description={step.empty.description}
              action={
                step.empty.action === null ? undefined : (
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={() => {
                      const fill = step.empty.action;
                      if (fill !== null) closeThen(fill.run);
                    }}
                  >
                    {step.empty.action.label}
                  </Button>
                )
              }
            />
          )
        ) : rows.length === 0 ? (
          <CommandMessage>{step.noMatch}</CommandMessage>
        ) : null}
      </CommandResults>
      <CommandFooter>
        <span role="status" className="min-w-0 truncate">
          {status}
        </span>
        {sheet ? null : (
          <Inline gap={3} as="span" align="center" className="shrink-0">
            <Inline gap={1} as="span" align="center">
              <KeyHint keys="Up arrow + Down arrow" />
              Select
            </Inline>
            <Inline gap={1} as="span" align="center">
              <KeyHint keys="Enter" />
              Open
            </Inline>
            <Inline gap={1} as="span" align="center">
              <KeyHint keys="Escape" />
              Close
            </Inline>
          </Inline>
        )}
      </CommandFooter>
    </CommandFrame>
  );
}
