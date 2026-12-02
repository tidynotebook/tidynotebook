import type { Task } from '@notesapp/core';

export type OrderedTask = Pick<
  Task,
  'id' | 'due' | 'priority' | 'position' | 'workspaceId'
>;

export function sameOrderGroup(a: OrderedTask, b: OrderedTask) {
  return (
    a.workspaceId === b.workspaceId &&
    a.due?.date === b.due?.date &&
    a.due?.time === b.due?.time &&
    a.priority === b.priority
  );
}

export function orderNeighbours<T extends OrderedTask>(tasks: readonly T[]) {
  const latest = new Map<string, T>();
  const neighbours = new Map<T, { before?: T; after?: T }>();
  for (const task of tasks) {
    const group = JSON.stringify([
      task.workspaceId,
      task.due?.date,
      task.due?.time,
      task.priority,
    ]);
    const before = latest.get(group);
    if (before) {
      neighbours.set(before, { ...neighbours.get(before), after: task });
      neighbours.set(task, { before });
    }
    latest.set(group, task);
  }
  return neighbours;
}
