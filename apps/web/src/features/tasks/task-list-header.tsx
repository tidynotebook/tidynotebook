import { lazy, Suspense, type ComponentType } from 'react';
import { floatingTimeAt } from '@tidynotebook/core';
import {
  Button,
  headerEndActionClassName,
  PageHeader,
  PlusIcon,
  Stack,
} from '@tidynotebook/ui';
import { dayLabel } from './date-labels.ts';
import type { TaskListModel } from './use-task-list.ts';

/** A part that loads after the list. The list works when it cannot load. */
const headerPart = <Props,>(
  load: () => Promise<ComponentType<Props>>,
  missing: ComponentType<Props> = () => null,
) =>
  lazy(() =>
    load().then(
      (part) => ({ default: part }),
      () => ({ default: missing }),
    ),
  );

// The keys do the same, so the list works without the buttons.
const TaskPickActions = headerPart<{ page: TaskListModel }>(
  async () => (await import('./task-pick-actions.tsx')).TaskPickActions,
  PickActionsMissing,
);

function PickActionsMissing() {
  return (
    <p className="text-secondary text-muted">
      The buttons could not load. Connect, then reload the page.
    </p>
  );
}

const WeekStrip = headerPart(
  async () => (await import('./week-strip.tsx')).WeekStrip,
);
const TaskSortMenu = headerPart(
  async () => (await import('./sort-menu.tsx')).TaskSortMenu,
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
            {/* At the edge, so it stays there when Add task goes away. */}
            {sortable && (
              <div className={headerEndActionClassName()}>
                <Suspense
                  fallback={
                    <span className="size-control coarse:size-touch-target" />
                  }
                >
                  <TaskSortMenu
                    list={sortable}
                    sort={sort.sort}
                    setSort={(choice) => void sort.choose(choice)}
                    busy={sort.busy}
                  />
                </Suspense>
              </div>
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
