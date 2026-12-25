/** The line that adds tasks to a list. */
import type { EarlyText } from './early-editor.tsx';
import type { newTaskDestination } from './input.ts';
import type { UnsavedTask } from './unsaved-tasks.ts';

/** A task that the device could not save. */
export type FailedTask = UnsavedTask & { readonly again: () => void };

export type AddTaskState = {
  readonly open: boolean;
  /** The day of the new tasks, when the person chose one in the list. */
  readonly date: string;
  /** The number of tasks added since the line opened. Each one has its own draft. */
  readonly added: number;
  /** Where the last task went, when it is not in the list on the page. */
  readonly addedTo: ReturnType<typeof newTaskDestination>;
  /** The text of the small editor, once the full one has its place. */
  readonly early: EarlyText | null;
  readonly failed: readonly FailedTask[];
};

export type AddTaskEvent =
  | { readonly type: 'open'; readonly date?: string }
  | { readonly type: 'noticeEnded' | 'close' | 'added' | 'retry' }
  | { readonly type: 'ready'; readonly early: EarlyText }
  | { readonly type: 'failed'; readonly task: FailedTask }
  | { readonly type: 'saved'; readonly addedTo: AddTaskState['addedTo'] };

export const closedAddTask: AddTaskState = {
  open: false,
  date: '',
  added: 0,
  addedTo: null,
  early: null,
  failed: [],
};

const noEarlyText: EarlyText = {
  text: '',
  description: '',
  inDescription: false,
  from: 0,
  to: 0,
};

export function addTaskReducer(
  state: AddTaskState,
  event: AddTaskEvent,
): AddTaskState {
  switch (event.type) {
    case 'open':
      return state.open && event.date === undefined
        ? state
        : { ...state, open: true, date: event.date ?? '' };
    case 'ready':
      return { ...state, early: event.early };
    case 'saved':
      return { ...state, addedTo: event.addedTo };
    case 'added':
      return {
        ...state,
        added: state.added + 1,
        early: state.early && noEarlyText,
      };
    case 'failed':
      return { ...state, failed: [...state.failed, event.task] };
    case 'retry':
      return { ...state, failed: [] };
    case 'noticeEnded':
      return { ...state, addedTo: null };
    case 'close':
      return closedAddTask;
  }
}
