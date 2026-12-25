import type { ReactNode } from 'react';
import { Button, SectionHeading, Stack } from '@tidynotebook/ui';
import { dayLabel } from './date-labels.ts';
import type { TaskRow } from './lists.ts';
import {
  headingMotion,
  taskRowKey,
  type rowMotion,
  type TaskGroups as Groups,
} from './task-list-rows.ts';
import { useDayDrop, type TaskDrag } from './use-task-drag.ts';

type Motion = ReturnType<typeof rowMotion>;

function TaskRowMotion({
  phase,
  heading = false,
  children,
}: {
  phase: Motion;
  heading?: boolean;
  children: ReactNode;
}) {
  return (
    <div data-task-motion={phase ?? ''} inert={phase === 'leaving'}>
      <div data-task-motion-content="">
        <div data-task-motion-space={heading ? 'heading' : 'row'}>
          {children}
        </div>
      </div>
    </div>
  );
}

/** The section of a day takes the tasks that a pointer drags to it. */
function GroupSection({
  group,
  drag,
  children,
}: {
  group: string;
  drag: TaskDrag | null;
  children: ReactNode;
}) {
  const { over, target } = useDayDrop(drag, group);
  return (
    <section
      data-task-day={drag ? group : undefined}
      className={
        'flex flex-col' +
        (drag ? ' scroll-mt-28 rounded-md' : '') +
        (over ? ' outline-2 outline-offset-4 outline-focus' : '')
      }
      {...(drag && target)}
    >
      {children}
    </section>
  );
}

/** The rows of a list under their headings. An edited row has no motion. */
export function TaskGroups({
  groups,
  drag,
  openGroups,
  motionOf,
  moveToToday,
  editorOf,
  children,
}: {
  groups: Groups;
  /** The tasks that a pointer drags to a day of the list, if it has days. */
  drag: TaskDrag | null;
  openGroups: ReadonlyMap<string, readonly TaskRow[]> | null;
  motionOf: (row: TaskRow) => Motion;
  /** Moves the overdue tasks, or `undefined` for a reader. */
  moveToToday: ((rows: readonly TaskRow[]) => void) | undefined;
  editorOf: (row: TaskRow) => ReactNode;
  children: (row: TaskRow, group: string, phase: Motion) => ReactNode;
}) {
  return (
    <Stack gap={0} data-task-groups={groups[0]?.[0] ? 'sections' : 'rows'}>
      {groups.map(([group, rows]) => {
        const inGroup = openGroups ? (openGroups.get(group) ?? []) : rows;
        return (
          <GroupSection key={group} group={group} drag={drag}>
            {group && (
              <TaskRowMotion heading phase={headingMotion(rows.map(motionOf))}>
                <SectionHeading
                  divider
                  label={
                    /^\d{4}-\d{2}-\d{2}$/.test(group)
                      ? dayLabel(group, true)
                      : group
                  }
                  action={
                    group === 'Overdue' && moveToToday ? (
                      <Button
                        variant="link"
                        textEdge="end"
                        disabled={inGroup.length === 0}
                        onClick={() => moveToToday(inGroup)}
                      >
                        Move to today
                      </Button>
                    ) : null
                  }
                />
              </TaskRowMotion>
            )}
            <div role="list">
              {rows.map((row) => {
                const key = row.task.workspaceId + taskRowKey(row);
                const editor = editorOf(row);
                if (editor)
                  return (
                    <div role="listitem" key={key} data-task-motion-space="row">
                      {editor}
                    </div>
                  );
                const phase = motionOf(row);
                return (
                  <TaskRowMotion key={key} phase={phase}>
                    {children(row, group, phase)}
                  </TaskRowMotion>
                );
              })}
            </div>
          </GroupSection>
        );
      })}
    </Stack>
  );
}
