import { floatingTimeAt } from '@tidynotebook/core';
import { Button, PageHeader, PlusIcon } from '@tidynotebook/ui';
import { dayLabel } from './date-labels.ts';
import { TaskSortMenu } from './sort-menu.tsx';
import type { TaskListModel } from './use-task-list.ts';

export function TaskListHeader({ page }: { page: TaskListModel }) {
  const { list, sort, view, add } = page;
  const showAdd = !page.completedList && !page.readOnly && !add.open;
  const sortable =
    list.id !== 'completed' && page.rows.length > 0 ? list.id : null;
  return (
    <PageHeader
      title={list.label}
      description={
        list.id === 'today'
          ? dayLabel(floatingTimeAt(page.now, view.zone).date, true)
          : undefined
      }
      actionAlignment="center"
      actionLayout="inline"
      actions={
        showAdd || sortable ? (
          <>
            {sortable && (
              <TaskSortMenu
                list={sortable}
                sort={sort.sort}
                setSort={(choice) => void sort.choose(choice)}
                busy={sort.busy}
              />
            )}
            {showAdd && (
              <Button
                ref={page.addButton}
                ariaControls="task-line"
                ariaExpanded={false}
                disabled={!view.store}
                onClick={() => add.send({ type: 'open' })}
                icon={<PlusIcon />}
              >
                Add task
              </Button>
            )}
          </>
        ) : undefined
      }
    />
  );
}
