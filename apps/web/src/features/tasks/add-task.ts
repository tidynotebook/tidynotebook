/** The line that adds tasks to a list. */
import type { newTaskDestination } from './input.ts';

export type AddTaskState = {
  readonly open: boolean;
  /** The day of the new tasks, when the person chose one in the list. */
  readonly date: string;
  /** The number of tasks added since the line opened. Each one has its own draft. */
  readonly added: number;
  /** Where the last task went, when it is not in the list on the page. */
  readonly addedTo: ReturnType<typeof newTaskDestination>;
};

export type AddTaskEvent =
  | { readonly type: 'open'; readonly date?: string }
  | { readonly type: 'added' | 'noticeEnded' | 'close' }
  | { readonly type: 'saved'; readonly addedTo: AddTaskState['addedTo'] };

export const closedAddTask: AddTaskState = {
  open: false,
  date: '',
  added: 0,
  addedTo: null,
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
    case 'saved':
      return { ...state, addedTo: event.addedTo };
    case 'added':
      return { ...state, added: state.added + 1 };
    case 'noticeEnded':
      return { ...state, addedTo: null };
    case 'close':
      return closedAddTask;
  }
}
