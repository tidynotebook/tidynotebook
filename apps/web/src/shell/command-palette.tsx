import { deadlineLabel } from '../features/tasks/task-facts.tsx';
import { useTasks } from '../features/tasks/use-tasks.ts';
import { taskDeadlineList } from '../features/tasks/lists.ts';
import {
  fixedRegionClasses,
  observeElementScrollEdges,
  Inline,
  Inset,
  bareFieldClassName,
  focusOutlineInset,
  Button,
  Dialog,
  DialogClose,
  useDialogListInset,
  DialogList,
  DialogListGroup,
  Stack,
  EmptyState,
  FileTextIcon,
  LoadingState,
  Notice,
  rowClassName,
  SearchIcon,
  TaskListIcon,
} from '@notesapp/ui';

/**
 * The one command palette of the application.
 *
 * `Cmd or Ctrl + P` opens it, and `Cmd or Ctrl + O` stays as an alias for
 * the people who learned it. There is no second search surface: the header
 * affordance opens this same dialog at every width, so a phone can search.
 *
 * An empty query lists the notes that changed last. A query lists the notes
 * whose name matches, then the notes whose text matches, then the actions.
 * The list is one `listbox`; the input keeps focus and points at the
 * highlighted row with `aria-activedescendant`.
 *
 * A content match shows the part of the note that matched. The excerpt is a
 * list of plain parts, so the marked words are real elements and no markup
 * from a note is ever put into the page.
 *
 * Every row reads `rowClassName`, the one recipe of a row, and every action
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
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate, useParams } from 'react-router';
import { searchFiles as searchRemote } from '@notesapp/api-client';
import type { LocalStore } from '@notesapp/sync';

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

/**
 * The search of the device reads the plain text of each note through the
 * Markdown parser, which the first screen does not need, so it loads with
 * the first search (record 0177).
 */
function loadDeviceSearch(): Promise<
  (typeof import('./device-search.ts'))['searchDevice']
> {
  return import('./device-search.ts').then((module) => module.searchDevice);
}

/** How many notes the list can hold at once. */
const noteLimit = 12;

/** How long the palette waits after a keystroke before it searches. */
const searchDelayMs = 150;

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

/** The class of the quiet label above a group of rows. */

/** Reads the content matches of one query from this device and the server. */
function useContentHits(
  query: string,
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
): {
  readonly hits: readonly PaletteHit[];
  readonly offline: boolean;
  readonly pending: boolean;
} {
  const request = useMemo(
    () => ({ query, store, accountId, workspaceId }),
    [query, store, accountId, workspaceId],
  );
  const [answer, setAnswer] = useState<ContentSearchAnswer | null>(null);

  useEffect(() => {
    const needle = query.trim();
    if (needle === '') return;
    const controller = new AbortController();
    let cancel = (): void => {};
    const timer = window.setTimeout(() => {
      const search = startContentSearch(
        request,
        (showEarly) =>
          searchContent(
            async () => {
              if (store === null || accountId === null) return [];
              const [search, files] = await Promise.all([
                loadDeviceSearch(),
                store.listSearchFiles(accountId, workspaceId),
              ]);
              return search({ query: needle, files }, controller.signal);
            },
            navigator.onLine
              ? async () => {
                  const result = await searchRemote({
                    path: { workspaceId },
                    query: { query: needle, limit: 50 },
                    signal: controller.signal,
                  });
                  return result.error !== undefined || result.data === undefined
                    ? []
                    : result.data.hits;
                }
              : null,
            showEarly,
          ),
        setAnswer,
      );
      cancel = search.cancel;
      void search.done;
    }, searchDelayMs);
    return () => {
      cancel();
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, store, accountId, workspaceId, request]);

  const current = currentContentSearch(request, answer);
  return {
    hits: current?.hits ?? [],
    offline: current?.offline ?? false,
    pending:
      query.trim() !== '' && (current === null || answer?.pending === true),
  };
}

/** What the palette passes to the body of its open dialog. */
type PaletteProps = {
  readonly workspaceId: string;
  readonly workspaceName: string;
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
            className={`break-words text-secondary text-muted ${sheet ? '' : 'md:hidden'}`}
          >
            {folder}
          </span>
        )}
        {match.excerpt !== null && (
          <span className="truncate text-muted">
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
        <span className="hidden max-w-1/3 shrink-0 truncate text-muted md:inline">
          {folder}
        </span>
      )}
    </>
  );
}

/** The open palette: its field, its one list and its keys. */
function PaletteDialog({
  workspaceId,
  workspaceName,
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
  // The content frame and its regions share one outer inset.
  const contentInset = useDialogListInset();
  const navigate = useNavigate();
  const { list } = useParams();
  const taskView = useTasks(workspaceId);
  const actions = useMemo(() => readActions(), [readActions]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const [query, setQuery] = useState('');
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
    step === null ? query : '',
    store,
    accountId,
    workspaceId,
  );

  const rows = useMemo<readonly Row[]>(() => {
    if (stepChoices !== null)
      return stepChoices.status === 'ready'
        ? rankChoices(query, stepChoices.choices).map((choice): Row => ({
            kind: 'choice',
            id: `palette-choice-${choice.id}`,
            choice,
          }))
        : [];
    const noteRows = rankNotes(query, notes, content.hits, noteLimit).map(
      (match): Row => ({
        kind: 'note',
        id: `palette-note-${match.fileId}`,
        match,
      }),
    );
    const actionRows = rankActions(query, actions).map((action): Row => ({
      kind: 'action',
      id: `palette-action-${action.id}`,
      action,
    }));
    const addTask = actions.find((action) => action.id === 'add-task');
    const title = query.trim();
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
    const now = Date.now();
    const taskRows = taskView.role
      ? rankTasks(query, taskView.tasks, noteLimit).map(
          ({ task, excerpt }): Row => {
            const zone = taskView.zoneOf(task);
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
    return [...noteRows, ...taskRows, ...actionRows];
  }, [
    stepChoices,
    query,
    notes,
    content.hits,
    actions,
    workspaceId,
    taskView.role,
    taskView.tasks,
    taskView.zoneOf,
  ]);

  useEffect(() => {
    setSelected(null);
  }, [query, stepId]);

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

  // A suggested task needs a selection before Enter can open it.
  const first = rows[0];
  const active = activeRowIndex(
    rows.findIndex((row) => row.id === selected),
    rows.length,
    first?.kind !== 'action' || !first.suggested,
  );
  const activeId = rows[active]?.id;
  const select = (index: number): void => setSelected(rows[index]?.id ?? null);
  // The first row of each kind carries a quiet section label, so notes and
  // actions read as two groups without leaving the one listbox. The choices
  // of a step carry the name of their action, so a person reads where they
  // are.
  const firstTask = rows.findIndex((row) => row.kind === 'task');
  const firstNote = rows.findIndex((row) => row.kind === 'note');
  const firstAction = rows.findIndex((row) => row.kind === 'action');
  const firstChoice = rows.findIndex((row) => row.kind === 'choice');
  const placeholder = step?.placeholder ?? 'Search notes, tasks, and actions';
  const searchStatus =
    content.pending ||
    (query.trim() !== '' &&
      taskView.role &&
      taskView.loading &&
      !taskView.failed)
      ? 'Searching...'
      : query.trim() !== '' && firstNote < 0 && firstTask < 0
        ? 'No notes or tasks match.'
        : rows.length === 0
          ? 'No notes or actions are available.'
          : '';
  const announcement =
    step === null || stepAction === null || stepChoices === null
      ? ''
      : pickAnnouncement(stepAction.label, step, stepChoices, rows.length);

  useEffect(
    () =>
      listRef.current ? observeElementScrollEdges(listRef.current) : undefined,
    [rows.length],
  );
  return (
    <DialogListGroup>
      <Inline
        gap={2}
        padX={contentInset}
        align="center"
        as="div"
        data-scroll-edge="above"
        className={fixedRegionClasses('bottom')}
      >
        <span className="shrink-0 text-muted" aria-hidden="true">
          <SearchIcon />
        </span>
        <input
          ref={inputRef}
          type="text"
          className={`${bareFieldClassName()} ${focusOutlineInset}`}
          value={query}
          placeholder={
            step === null && contentInset === 4 ? 'Search' : placeholder
          }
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
              run(rows[active]);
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
        {contentInset === 4 ? (
          <DialogClose label="Close search" onClose={onClose} />
        ) : (
          <span className="hidden shrink-0 sm:inline">
            <KeyHint keys="Escape" />
          </span>
        )}
      </Inline>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      {stepChoices?.status === 'ready' && stepChoices.notice !== null ? (
        <Inset padX={contentInset} as="p" className="text-secondary text-muted">
          {stepChoices.notice}
        </Inset>
      ) : null}
      <Stack
        gap={contentInset}
        className={
          step !== null && rows.length === 0 ? 'hidden' : 'overflow-hidden'
        }
      >
        {step === null ? (
          <Inset
            data-search-scope=""
            padX={contentInset}
            as="p"
            className="text-secondary text-muted"
          >
            In {workspaceName}
            {content.offline ? ' · Offline, results from this device' : ''}
            {query.trim() === '' ? null : (
              <span className="block">
                {taskView.failed
                  ? 'Tasks could not be read from this device.'
                  : 'Task results only include tasks saved on this device.'}
              </span>
            )}
          </Inset>
        ) : null}
        {step === null && searchStatus !== '' ? (
          <Inset
            padX={contentInset}
            as="p"
            className="text-secondary text-muted"
            role="status"
          >
            {searchStatus}
          </Inset>
        ) : null}
        <DialogList
          ref={listRef}
          id="command-palette-list"
          className="ui-content-list max-h-80 list-none overflow-y-auto empty:hidden"
          role="listbox"
          aria-label={stepAction?.label ?? 'Results'}
        >
          {rows.map((row, index) => (
            <Fragment key={row.id}>
              {index === firstTask && (
                <Inset
                  as="li"
                  padX={0}
                  padY={1}
                  role="presentation"
                  className="text-group text-muted"
                >
                  Tasks
                </Inset>
              )}
              {index === firstNote ? (
                <Inset
                  as="li"
                  padX={0}
                  padY={index === 0 ? 0 : 1}
                  role="presentation"
                  className="text-group text-muted"
                >
                  Notes
                </Inset>
              ) : null}
              {index === firstAction ? (
                <Inset
                  as="li"
                  padX={0}
                  padY={index === 0 ? 0 : 1}
                  role="presentation"
                  className="text-group text-muted"
                >
                  Actions
                </Inset>
              ) : null}
              {index === firstChoice ? (
                <Inset
                  as="li"
                  padX={0}
                  padY={index === 0 ? 0 : 1}
                  role="presentation"
                  className="text-group text-muted"
                >
                  {stepAction?.label}
                </Inset>
              ) : null}
              <li
                id={row.id}
                role="option"
                aria-selected={index === active}
                className={rowClassName({
                  selected: index === active,
                  contentEdge: true,
                  className: '',
                })}
                onMouseEnter={() => setSelected(row.id)}
                onMouseDown={(event): void => {
                  event.preventDefault();
                  run(row);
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
                    <span className="min-w-0 flex-1 truncate">
                      {row.choice.label}
                    </span>
                    {row.choice.detail === null ? null : (
                      <span className="shrink-0 truncate text-muted">
                        {row.choice.detail}
                      </span>
                    )}
                  </>
                ) : row.kind === 'note' ? (
                  <NoteResult match={row.match} sheet={contentInset === 4} />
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
            </Fragment>
          ))}
        </DialogList>
      </Stack>
      {step === null || stepChoices === null ? null : stepChoices.status ===
          'loading' || stepChoices.status === 'unavailable' ? (
        <Inset padX={contentInset} as="div">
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
              stepAction === null ? undefined : emptyStateIcon(stepAction.icon)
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
        <Inset padX={contentInset} as="p" className="text-secondary text-muted">
          {step.noMatch}
        </Inset>
      ) : null}
    </DialogListGroup>
  );
}
