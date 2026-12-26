/** The line that adds tasks to a list. */
import type { EarlyCaret } from './early-editor.tsx';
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
  /** The workspace of the last task, which the next one starts with. */
  readonly target: string | null;
  /** Where the last task went, when it is not in the list on the page. */
  readonly addedTo: ReturnType<typeof newTaskDestination>;
  /** The caret of the small editor, once the full one has its place. */
  readonly caret: EarlyCaret | null;
  readonly failed: readonly FailedTask[];
};

export type AddTaskEvent =
  | { readonly type: 'open'; readonly date?: string }
  | { readonly type: 'noticeEnded' | 'close' | 'retry' }
  | { readonly type: 'added'; readonly target?: string }
  | { readonly type: 'ready'; readonly caret: EarlyCaret }
  | { readonly type: 'failed'; readonly task: FailedTask }
  | { readonly type: 'saved'; readonly addedTo: AddTaskState['addedTo'] };

export const closedAddTask: AddTaskState = {
  open: false,
  date: '',
  added: 0,
  target: null,
  addedTo: null,
  caret: null,
  failed: [],
};

const firstPlace: EarlyCaret = {
  inDescription: false,
  from: undefined,
  to: undefined,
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
      return { ...state, caret: event.caret };
    case 'saved':
      return { ...state, addedTo: event.addedTo };
    case 'added':
      return {
        ...state,
        added: state.added + 1,
        target: event.target ?? state.target,
        caret: state.caret && firstPlace,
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
