import type { Task } from '@notesapp/core';

type OrderedTask = Pick<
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

function positionBetween(left: string, right: string | undefined) {
  if (right === undefined) return left + 'M';
  if (left >= right) return null;
  let index = 0;
  while (index < left.length && left[index] === right[index]) index++;
  const low = left.charCodeAt(index) || 32;
  const high = right.charCodeAt(index);
  const candidate =
    high - low > 1
      ? left.slice(0, index) +
        String.fromCharCode(Math.floor((Math.min(high, 126) + low) / 2))
      : left + 'M';
  return candidate > left && candidate < right ? candidate : null;
}

export function reorderTasks<T extends OrderedTask>(
  ordered: readonly T[],
  source: T,
  target: T,
) {
  const group = ordered.filter((task) => sameOrderGroup(task, source));
  const from = group.findIndex((task) => task.id === source.id);
  const to = group.findIndex(
    (task) => task.id === target.id && sameOrderGroup(task, target),
  );
  if (from < 0 || to < 0 || from === to) return [];
  group.splice(from, 1);
  group.splice(to, 0, source);
  const key = positionBetween(
    group[to - 1]?.position ?? '',
    group[to + 1]?.position,
  );
  if (key && key.length <= 256) return [{ task: source, position: key }];
  // Equal imported positions or a full-length key can leave no room between neighbours.
  return group
    .map((task, index) => ({
      task,
      position: (index + 1).toString(36).padStart(8, '0') + 'M',
    }))
    .filter(({ task, position }) => task.position !== position);
}
