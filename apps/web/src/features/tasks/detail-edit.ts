import type { TaskFields } from '@notesapp/core';

export function taskTextEdit(
  field: 'title' | 'description',
  saved: string,
  draft: string,
  exit: 'enter' | 'blur' | 'escape',
): Partial<Pick<TaskFields, 'title' | 'description'>> | undefined {
  if (exit === 'escape' || draft === saved) return;
  const value =
    field === 'title' ? draft.replace(/[\r\n]+/g, ' ').trim() : draft;
  if (
    value === saved ||
    (field === 'title' && (!value || value.length > 500)) ||
    (field === 'description' && value.length > 10000)
  )
    return;
  return { [field]: value };
}
