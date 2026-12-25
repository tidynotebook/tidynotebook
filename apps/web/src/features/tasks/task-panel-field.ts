/** A field that only the side panel edits. */
export type TaskPanelField = 'steps' | 'repeat' | 'reminders' | 'source';

/**
 * The id of the side panel field that a mark moves the focus to. It names the
 * task, because the panel can still show another one when the mark is pressed.
 */
export function taskPanelFieldId(
  field: TaskPanelField,
  task: { readonly id: string },
) {
  return `task-panel-${field}-${task.id}`;
}

/** The control that reschedules all picked tasks. Their day picker opens at it. */
export const pickedDateId = 'task-picked-date';
