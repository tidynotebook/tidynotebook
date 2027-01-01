import { Link, useLocation } from 'react-router';
import {
  BulletListIcon,
  CalendarDayIcon,
  CalendarIcon,
  CheckIcon,
  PersonIcon,
  UsersIcon,
  Stack,
  Inline,
  rowClassName,
  SectionHeading,
} from '@tidynotebook/ui';
import { DueCount } from './rail-count.tsx';
import { useTaskScope } from './scope.ts';
import { useNow } from '../../shell/now.ts';
import { taskLists } from './lists.ts';
import { useTaskCount } from './use-task-rows.ts';
import { useTasks } from './use-tasks.ts';

const icons = [
  BulletListIcon,
  CalendarDayIcon,
  CalendarIcon,
  CheckIcon,
  PersonIcon,
  UsersIcon,
];
export function TaskNavigation({
  workspaceId,
  onNavigate,
}: {
  workspaceId: string;
  onNavigate: () => void;
}) {
  const view = useTasks(workspaceId);
  const location = useLocation(),
    now = useNow();
  return (
    <Stack as="nav" gap={3} aria-label="Task lists">
      {[taskLists.slice(0, 4), taskLists.slice(4)].map((lists, group) => (
        <Stack key={lists[0]?.id} gap={0.5}>
          {group === 1 && <SectionHeading level={2} label="Assigned" />}
          {lists.map((list) => (
            <TaskNavigationRow
              key={list.id}
              list={list}
              index={taskLists.indexOf(list)}
              workspaceId={workspaceId}
              view={view}
              now={now}
              pathname={location.pathname}
              onNavigate={onNavigate}
            />
          ))}
        </Stack>
      ))}
    </Stack>
  );
}

function TaskNavigationRow({
  list,
  index,
  workspaceId,
  view,
  now,
  pathname,
  onNavigate,
}: {
  list: (typeof taskLists)[number];
  index: number;
  workspaceId: string;
  view: ReturnType<typeof useTasks>;
  now: number;
  pathname: string;
  onNavigate: () => void;
}) {
  const { id, label } = list;
  const scope = useTaskScope(workspaceId, id, view);
  const Icon = icons[index] ?? BulletListIcon,
    to = '/w/' + workspaceId + '/tasks/' + id;
  const selected = pathname === to || pathname.startsWith(to + '/');
  const count = useTaskCount({
    list: id,
    loading: view.loading,
    tasks: scope.tasks,
    account: view.account?.accountId ?? '',
    now,
    zoneOf: view.zoneOf,
  });
  return (
    <Link
      className={rowClassName({
        current: selected,
        className: 'ui-sidebar-row',
      })}
      to={to}
      aria-current={selected ? 'page' : undefined}
      onClick={onNavigate}
    >
      <Inline gap={2} className="min-w-0 flex-1">
        <Icon />
        <span>{label}</span>
      </Inline>
      {count !== null && (
        <span className="text-secondary text-muted">{count}</span>
      )}
    </Link>
  );
}

export function AllWorkspacesCount({
  workspaceId,
  view,
}: {
  workspaceId: string;
  view: ReturnType<typeof useTasks>;
}) {
  const scope = useTaskScope(workspaceId, 'today', view);
  return <DueCount tasks={scope.tasks} view={view} />;
}
