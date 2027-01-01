/**
 * The words of tasks that no store holds: the ones on their way to a save, and
 * the stranded ones, which a message shows. Each one stays with its account and
 * its workspace. This device keeps them, because the page can end before a save
 * does. The page asks before it closes while the device does not have them.
 */
import type { Task } from '@tidynotebook/core';
import type { EditFields } from './inline-edit.ts';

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
    /** The task that the save makes or changes. */
    readonly id?: string;
    /** A line that ended with Enter. */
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
    /** The task at the start of that change. */
    readonly start?: Task;
    /** What the save of that change writes, once it runs. */
    readonly fields?: EditFields;
    /** The workspace that the person chose, if it is not the one of the list. */
    readonly target?: string;
  };

let owner = '';
const saving = new Set<UnsavedTask>();
let stranded: readonly UnsavedTask[] = [];
const listeners = new Set<() => void>();
/**
 * Writes the tasks of an account to this device, in place of the last ones.
 * Answers false when one has no place there. `kept-tasks.ts` brings it.
 */
export type TaskKeeper = (
  accountId: string,
  tasks: readonly UnsavedTask[],
) => boolean;
let keeper: TaskKeeper | null = null;
let isKept = true;

export const taskOwner = (): string => owner;

function askBeforeLeaving(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

/** Whether this device keeps all the tasks that wait. */
export const areTasksKept = (): boolean => isKept;

function changed(): void {
  const tasks = [...stranded, ...saving];
  isKept = keeper?.(owner, tasks) ?? !tasks.length;
  // The listener can keep a page out of the memory of the browser.
  if (!isKept) window.addEventListener('beforeunload', askBeforeLeaving);
  else window.removeEventListener('beforeunload', askBeforeLeaving);
  for (const listener of listeners) listener();
}

export function keepTasksWith(next: TaskKeeper): void {
  keeper = next;
  changed();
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
