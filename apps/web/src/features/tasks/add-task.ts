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
  /** What the person typed before the field of the next task was there. */
  readonly typed: string;
};

export type AddTaskEvent =
  | { readonly type: 'open'; readonly date?: string }
  | { readonly type: 'noticeEnded' | 'close' | 'placed' }
  | { readonly type: 'added' | 'typed'; readonly typed: string }
  | { readonly type: 'saved'; readonly addedTo: AddTaskState['addedTo'] };

export const closedAddTask: AddTaskState = {
  open: false,
  date: '',
  added: 0,
  addedTo: null,
  typed: '',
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
      return { ...state, added: state.added + 1, typed: event.typed };
    case 'typed':
      return { ...state, typed: event.typed };
    case 'placed':
      return { ...state, typed: '' };
    case 'noticeEnded':
      return { ...state, addedTo: null };
    case 'close':
      return closedAddTask;
  }
}
