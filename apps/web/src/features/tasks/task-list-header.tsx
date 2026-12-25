import { lazy, Suspense, type ComponentType } from 'react';
import { floatingTimeAt } from '@tidynotebook/core';
import { Button, PageHeader, PlusIcon, Stack } from '@tidynotebook/ui';
import { dayLabel } from './date-labels.ts';
import { TaskSortMenu } from './sort-menu.tsx';
import type { TaskListModel } from './use-task-list.ts';

type HeaderPart = ComponentType<{ page: TaskListModel }>;

// The keys do the same, so the list works without the buttons.
const TaskPickActions = lazy(() =>
  import('./task-pick-actions.tsx').then(
    ({ TaskPickActions }): { default: HeaderPart } => ({
      default: TaskPickActions,
    }),
    (): { default: HeaderPart } => ({ default: PickActionsMissing }),
  ),
);

function PickActionsMissing() {
  return (
    <p className="text-secondary text-muted">
      The buttons could not load. Connect, then reload the page.
    </p>
  );
}

// The list works without the week, so it only stays away when it cannot load.
const WeekStrip = lazy(() =>
  import('./week-strip.tsx').then(
    ({ WeekStrip }): { default: HeaderPart } => ({ default: WeekStrip }),
    (): { default: HeaderPart } => ({ default: () => null }),
  ),
);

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
          ? picking
            ? list.label
            : dayLabel(floatingTimeAt(page.now, view.zone).date, true)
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
  const week = list.id === 'upcoming';
  return (
    <Stack
      gap={{ fine: 4, coarse: 3 }}
      className={
        picking ? 'sticky top-0 z-10 bg-page' : week ? 'contents!' : undefined
      }
    >
      {header}
      <span role="status" className="sr-only">
        {picking ? `${picks.count} selected` : ''}
      </span>
      {week && (
        <div className={picking ? undefined : 'sticky top-0 z-10'}>
          <Suspense fallback={<div className="h-23" />}>
            <WeekStrip page={page} />
          </Suspense>
        </div>
      )}
    </Stack>
  );
}
