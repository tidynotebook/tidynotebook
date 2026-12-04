const sortableLists = [
  'inbox',
  'today',
  'upcoming',
  'assigned-to-me',
  'assigned-to-others',
] as const;
export const taskListSorts = [
  'default',
  'deadline-asc',
  'deadline-desc',
  'priority-asc',
  'priority-desc',
  'added-asc',
  'added-desc',
  'title-asc',
  'title-desc',
] as const;

export type SortableTaskList = (typeof sortableLists)[number];
export type TaskListSort = (typeof taskListSorts)[number];
export function isTaskListSort(value: unknown): value is TaskListSort {
  return taskListSorts.some((choice) => choice === value);
}
export type TaskListSorts = Readonly<
  Partial<Record<SortableTaskList, TaskListSort>>
>;

export function isTaskListSorts(value: unknown): value is TaskListSorts {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([list, sort]) =>
        sortableLists.some((id) => id === list) &&
        isTaskListSort(sort) &&
        (list !== 'inbox' ||
          (sort !== 'deadline-asc' && sort !== 'deadline-desc')),
    )
  );
}
