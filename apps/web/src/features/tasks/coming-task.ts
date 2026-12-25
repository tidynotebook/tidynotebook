/**
 * The words of new tasks that have no field yet: the ones after "Add task" in
 * the search, until the page of tasks is there, and the stranded ones, which a
 * message shows and the next add line gets.
 */

export type ComingTask = {
  readonly text: string;
  /** Whether Escape ended the command. */
  readonly isLeft: boolean;
  readonly hadFocus: boolean;
};

/** The hidden field of a command, as `hold-coming-task.ts` makes it. */
export type Coming = {
  readonly path: string;
  /** Waits until no input method is in the middle of a word. */
  readonly settled: () => Promise<void>;
  readonly end: () => ComingTask;
};

let coming: Coming | null = null;
let stranded = '';
const listeners = new Set<() => void>();

export const strandedTask = (): string => stranded;

export function onStrandedTask(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function strandTask(words: string): void {
  stranded = words;
  for (const listener of listeners) listener();
}

/** Keeps the words of tasks that the page could not add. */
export function giveBackTask(words: string): void {
  if (words.trim()) strandTask(stranded + (stranded && '\n') + words);
}

export type TaskWords = {
  readonly line: string;
  readonly description: string;
};

/** All words of a task, in one line. */
export const wordsOfTask = ({ line, description }: TaskWords): string =>
  `${line} ${description}`.replace(/\s+/g, ' ').trim();

/** Keeps tasks that ended with Enter. The next add line saves them. */
export const giveBackTasks = (tasks: readonly TaskWords[]): void =>
  giveBackTask(tasks.map(wordsOfTask).join('\n') + '\n');

function end(): ComingTask | undefined {
  const last = coming;
  coming = null;
  return last?.end();
}

/** Ends the command, unless `pathname` is its own page. */
export function leaveComingTask(pathname?: string): void {
  if (coming?.path !== pathname) giveBackTask(end()?.text ?? '');
}

/** Only one command waits at a time. */
export function setComingTask(next: Coming): void {
  leaveComingTask();
  coming = next;
}

/** Whether a field has words to take before it can take keys of its own. */
export const taskWordsWait = (): boolean => coming !== null || stranded !== '';

/** Takes the words. A field with words of its own takes no stranded ones. */
export async function takeComingTask(isBlank: boolean): Promise<ComingTask> {
  await coming?.settled();
  const taken = end();
  if (taken) return taken;
  const text = isBlank ? stranded : '';
  if (text) strandTask('');
  return { text, isLeft: false, hadFocus: false };
}
