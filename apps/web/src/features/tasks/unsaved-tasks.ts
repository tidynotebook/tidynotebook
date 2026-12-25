/**
 * The words of tasks that no store holds: the ones on their way to a save, and
 * the stranded ones, which a message shows. Each one stays with its account and
 * its workspace, and the page asks before it closes while one waits.
 */

export type TaskWords = {
  readonly line: string;
  readonly description: string;
};

export type TaskPlace = {
  readonly accountId: string;
  /** The workspace of the list where the person typed. */
  readonly workspaceId: string;
};

export type UnsavedTask = TaskWords &
  TaskPlace & {
    /** A line that ended with Enter before the code of its save was there. */
    readonly ended?: {
      readonly instant: number;
      /** The day of its list, or nothing. */
      readonly day: string;
      /** Runs after its save. */
      readonly saved: (() => void) | undefined;
    };
    /** Tries a save again that failed. */
    readonly again?: () => void;
    /** The words change a task that is there already. */
    readonly isEdit?: boolean;
  };

let owner = '';
const saving = new Set<UnsavedTask>();
let stranded: readonly UnsavedTask[] = [];
const listeners = new Set<() => void>();

export const taskOwner = (): string => owner;

/** Whether tasks wait that no store holds. */
export const unsavedTasksWait = (): boolean =>
  saving.size > 0 || stranded.length > 0;

function askBeforeLeaving(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

function changed(): void {
  // The listener can keep a page out of the memory of the browser.
  if (unsavedTasksWait())
    window.addEventListener('beforeunload', askBeforeLeaving);
  else window.removeEventListener('beforeunload', askBeforeLeaving);
  for (const listener of listeners) listener();
}

export const strandedTasks = (): readonly UnsavedTask[] => stranded;

export function onStrandedTasks(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Keeps a task until its save ends. */
export function holdTask(task: UnsavedTask): void {
  saving.add(task);
  changed();
}

/** Forgets a task: a store holds it, or another try has it. */
export function settleTask(task: UnsavedTask): void {
  if (saving.delete(task)) changed();
}

/** Shows words in a message. The words of an account that left go away. */
export function strandTask(task: UnsavedTask): void {
  saving.delete(task);
  if (task.accountId === owner && (task.line + task.description).trim())
    stranded = [...stranded, task];
  changed();
}

export function dropStrandedTasks(tasks: readonly UnsavedTask[]): void {
  stranded = stranded.filter((task) => !tasks.includes(task));
  changed();
}

/** Drops the words of each other account, also after a sign-out in another tab. */
export function keepTasksOf(accountId: string): void {
  owner = accountId;
  for (const task of saving) if (task.accountId !== owner) saving.delete(task);
  stranded = stranded.filter((task) => task.accountId === owner);
  changed();
}

export const isTaskPlace = (one: TaskPlace, other: TaskPlace): boolean =>
  one.accountId === other.accountId && one.workspaceId === other.workspaceId;

/** The words of each task, in one line. */
export const wordsOfTasks = (tasks: readonly TaskWords[]): string =>
  tasks
    .flatMap(({ line, description }) =>
      `${line}${description && ` ${description.replace(/\s+/g, ' ')}`}`
        .split('\n')
        .filter((words) => words.trim()),
    )
    .map((words) => `"${words.trim()}"`)
    .join(', ');
