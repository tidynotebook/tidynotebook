import { CheckCircleIcon, EmptyState, TaskListIcon } from '@tidynotebook/ui';
import type { TaskListId } from './lists.ts';

const emptyLists: Record<TaskListId, { title?: string; description: string }> =
  {
    inbox: { description: 'Tasks without a deadline show here.' },
    today: {
      title: 'Nothing left for today',
      description:
        'Tasks with a deadline today show here. Tasks without a deadline go to Inbox.',
    },
    upcoming: { description: 'Tasks with a future deadline show here.' },
    completed: {
      title: 'No completed tasks',
      description: 'Tasks you complete show here.',
    },
    'assigned-to-me': { description: 'Tasks assigned to you show here.' },
    'assigned-to-others': {
      description: 'Tasks assigned to other people show here.',
    },
  };

export function TaskListEmpty({ list }: { list: TaskListId }) {
  const { title = 'No tasks in this list', description } = emptyLists[list];
  return (
    <EmptyState
      icon={
        list === 'today' || list === 'completed' ? (
          <CheckCircleIcon size={20} />
        ) : (
          <TaskListIcon />
        )
      }
      title={title}
      description={description}
    />
  );
}
