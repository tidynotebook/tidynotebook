import type { Task } from '@tidynotebook/core';
import { Button, ListRow, pageGroupLabelClassName } from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { deleteTrashLabel } from '../../lib/delete-label.ts';
import { trashListClassName } from '../../lib/trash-view.ts';

/** The tasks in Trash, below the notes. */
export function DeletedTasks({
  tasks,
  canRestore,
  canPurge,
  onRestore,
  onDelete,
}: {
  readonly tasks: readonly Task[];
  readonly canRestore: boolean;
  readonly canPurge: boolean;
  readonly onRestore: (task: Task, at: number) => void;
  readonly onDelete: (task: Task) => void;
}): ReactNode {
  if (tasks.length === 0) return null;
  return (
    <section aria-label="Deleted tasks">
      <h2 className={pageGroupLabelClassName()}>Deleted tasks</h2>
      <ul className={trashListClassName}>
        {tasks.map((task, at) => (
          <ListRow contentEdge key={task.id}>
            <span className="min-w-0 flex-1 truncate">{task.title}</span>
            {canRestore && (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => onRestore(task, at)}
              >
                Restore
              </Button>
            )}
            {canPurge && (
              <Button
                variant="ghost"
                tone="danger"
                size="compact"
                onClick={() => onDelete(task)}
              >
                {deleteTrashLabel}
              </Button>
            )}
          </ListRow>
        ))}
      </ul>
    </section>
  );
}
