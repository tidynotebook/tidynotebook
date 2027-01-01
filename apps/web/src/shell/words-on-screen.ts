import { taskWordsWait } from '../features/tasks/coming-task.ts';
import { noteWordsWait } from '../lib/note-typing.ts';

/**
 * Whether typed words wait that no store and no field has: the first keys of a
 * note or a task that opens, and words that the app could not save.
 */
export const wordsOnScreenWait = (): boolean =>
  taskWordsWait() || noteWordsWait();
