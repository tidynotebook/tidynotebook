import { generateUUID, type Task } from '@notesapp/core';
import type { QueuedTaskCommand } from '@notesapp/sync';
import { sameOrderGroup, type OrderedTask } from './order-neighbours.ts';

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

export function reorderCommands(
  ordered: readonly Task[],
  source: Task,
  target: Task,
  deviceId: string,
): QueuedTaskCommand[] {
  return reorderTasks(ordered, source, target).map(({ task, position }) => ({
    operation: 'updateTask',
    taskId: task.id,
    body: {
      mutationId: generateUUID(),
      deviceId,
      seenRevision: task.revision,
      command: { kind: 'reorder', position },
    },
  }));
}
