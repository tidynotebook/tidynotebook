/** The line that adds tasks to a list. */
import type { EarlyText } from './early-editor.tsx';
import type { newTaskDestination } from './input.ts';
import type { RowDraft } from './row-draft.ts';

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
  /** The draft that the editor starts with, after a save of it failed. */
  readonly draft: RowDraft | null;
  /** The drafts whose saves failed, until the field is empty. */
  readonly returned: readonly RowDraft[];
};

export type AddTaskEvent =
  | { readonly type: 'open'; readonly date?: string }
  | { readonly type: 'noticeEnded' | 'close' | 'added' | 'takeBack' }
  | { readonly type: 'ready'; readonly early: EarlyText }
  | { readonly type: 'returned'; readonly draft: RowDraft }
  | { readonly type: 'saved'; readonly addedTo: AddTaskState['addedTo'] };

export const closedAddTask: AddTaskState = {
  open: false,
  date: '',
  added: 0,
  addedTo: null,
  early: null,
  draft: null,
  returned: [],
};

const noEarlyText: EarlyText = {
  text: '',
  description: '',
  inDescription: false,
  from: 0,
  to: 0,
};

/** The next editor, with nothing of the last one. */
const next = (state: AddTaskState, draft: RowDraft | null): AddTaskState => ({
  ...state,
  added: state.added + 1,
  early: state.early && noEarlyText,
  draft,
});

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
      return next(state, null);
    case 'returned':
      return {
        ...state,
        open: true,
        returned: [...state.returned, event.draft],
      };
    case 'noticeEnded':
      return { ...state, addedTo: null };
    case 'takeBack':
    case 'close': {
      const [draft, ...returned] = state.returned;
      // A task that is not saved keeps the line open.
      if (draft) return { ...next(state, draft), returned };
      return event.type === 'close' ? closedAddTask : state;
    }
  }
}
