/** A field that only the side panel edits. */
export type TaskPanelField = 'repeat' | 'reminders' | 'source';

/** The id of the side panel field that a mark moves the focus to. */
export function taskPanelFieldId(field: TaskPanelField) {
  return 'task-panel-' + field;
}
