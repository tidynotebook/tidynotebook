/** A field that only the side panel edits. */
export type TaskPanelField = 'steps' | 'repeat' | 'reminders' | 'source';

/** The id of the side panel field that a mark moves the focus to. */
export function taskPanelFieldId(field: TaskPanelField) {
  return 'task-panel-' + field;
}

/** The control that reschedules all picked tasks. Their day picker opens at it. */
export const pickedDateId = 'task-picked-date';
