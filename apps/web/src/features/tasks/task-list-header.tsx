import { lazy, Suspense } from 'react';
import { floatingTimeAt } from '@tidynotebook/core';
import { Button, PageHeader, PlusIcon } from '@tidynotebook/ui';
import { dayLabel } from './date-labels.ts';
import { TaskSortMenu } from './sort-menu.tsx';
import type { TaskListModel } from './use-task-list.ts';

const loadPickActions = () => import('./task-pick-actions.tsx');
const TaskPickActions = lazy(async () => ({
  default: (await loadPickActions()).TaskPickActions,
}));

export function TaskListHeader({ page }: { page: TaskListModel }) {
  const { list, sort, view, add, picks } = page;
  const showAdd = !page.completedList && !page.readOnly && !add.open;
  const sortable =
    list.id !== 'completed' && page.rows.length > 0 ? list.id : null;
  const picking = picks.count > 0;
  const header = (
    <PageHeader
      title={picking ? `${picks.count} selected` : list.label}
      description={
        list.id === 'today'
          ? dayLabel(floatingTimeAt(page.now, view.zone).date, true)
          : undefined
      }
      actionAlignment="center"
      actionLayout="inline"
      actions={
        picking ? (
          <Suspense fallback={null}>
            <TaskPickActions page={page} />
          </Suspense>
        ) : showAdd || sortable ? (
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
  // The header takes the place of the actions, so no row moves with the first
  // pick, and it stays in view while the person picks rows further down.
  return (
    <div className={picking ? 'sticky top-0 z-10 bg-page' : undefined}>
      {header}
      <span role="status" className="sr-only">
        {picking ? `${picks.count} selected` : ''}
      </span>
    </div>
  );
}
