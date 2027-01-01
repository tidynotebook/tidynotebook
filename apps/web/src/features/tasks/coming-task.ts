/**
 * The words after "Add task" in the search, until the page of tasks is there.
 * The next add line gets the ones that no page took.
 */
import {
  areTasksKept,
  dropStrandedTasks,
  isTaskPlace,
  strandTask,
  strandedTasks,
  type TaskPlace,
} from './unsaved-tasks.ts';

export type ComingTask = {
  readonly text: string;
  /** Whether Escape ended the command. */
  readonly isLeft: boolean;
  readonly hadFocus: boolean;
};

/** The hidden field of a command, as `hold-coming-task.ts` makes it. */
export type Coming = TaskPlace & {
  readonly text: () => string;
  readonly path: string;
  /** Waits until no input method is in the middle of a word. */
  readonly settled: () => Promise<void>;
  readonly end: () => ComingTask;
};

let coming: Coming | null = null;

function end(): ComingTask | undefined {
  const last = coming;
  coming = null;
  return last?.end();
}

/** Keeps words for the next add line of the workspace. */
export const strandText = (
  { accountId, workspaceId }: TaskPlace,
  line: string,
  description = '',
): void => strandTask({ accountId, workspaceId, line, description });

/** Ends the command, unless `pathname` is its own page. */
export function leaveComingTask(pathname?: string): void {
  if (!coming || coming.path === pathname) return;
  const place = coming;
  strandText(place, end()?.text ?? '');
}

/** Only one command waits at a time. */
export function setComingTask(next: Coming): void {
  leaveComingTask();
  coming = next;
}

/** The words with no Enter that wait for the next add line. */
const strandedText = (place: TaskPlace) =>
  strandedTasks().filter(
    (task) =>
      isTaskPlace(task, place) && !task.isEdit && !task.ended && !task.again,
  );

const comesTo = (place: TaskPlace): boolean =>
  coming !== null && isTaskPlace(coming, place);

/** Whether a field has words to take before it can take keys of its own. */
export const isTaskComing = (place: TaskPlace): boolean =>
  comesTo(place) || strandedText(place).length > 0;

/** Whether words of tasks wait that this device does not keep. */
export const taskWordsWait = (): boolean =>
  !areTasksKept() || !!coming?.text().trim();

/** Takes the words. A field with words of its own takes no stranded ones. */
export async function takeComingTask(
  place: TaskPlace,
  isBlank: boolean,
): Promise<ComingTask> {
  if (comesTo(place)) await coming?.settled();
  const taken = comesTo(place) ? end() : undefined;
  if (taken) return taken;
  const tasks = isBlank ? strandedText(place) : [];
  dropStrandedTasks(tasks);
  return {
    text: tasks
      .map(({ line, description }) =>
        `${line} ${description.replace(/\s+/g, ' ')}`.trimEnd(),
      )
      .join('\n'),
    isLeft: false,
    hadFocus: false,
  };
}
