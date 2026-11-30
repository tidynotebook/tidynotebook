import { Link, useLocation } from 'react-router';
import {
  BulletListIcon,
  CalendarDayIcon,
  CalendarIcon,
  CheckIcon,
  PersonIcon,
  UsersIcon,
  Stack,
  Inset,
  Inline,
  rowClassName,
  SectionHeading,
} from '@notesapp/ui';
import { useTaskScope } from './scope.ts';
import { useNow } from '../../shell/now.ts';
import { taskLists, rowsForList } from './lists.ts';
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
    <Stack as="nav" gap={0.5} aria-label="Task lists">
      {taskLists.map((list, index) => (
        <TaskNavigationRow
          key={list.id}
          list={list}
          index={index}
          workspaceId={workspaceId}
          view={view}
          now={now}
          pathname={location.pathname}
          onNavigate={onNavigate}
        />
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
  const selected = pathname === to;
  const count =
    id === 'completed'
      ? null
      : rowsForList(
          id,
          scope.tasks,
          view.completions,
          view.account?.accountId ?? '',
          now,
          view.zoneOf,
        ).length;
  return (
    <Stack gap={1}>
      {id === 'assigned-to-me' && <SectionHeading label="Assigned" />}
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
    </Stack>
  );
}
export function TaskRailCount({ workspaceId }: { workspaceId: string }) {
  const view = useTasks(workspaceId);
  const scope = useTaskScope(workspaceId, 'today', view);
  const now = useNow();
  const count = rowsForList(
    'today',
    scope.tasks,
    view.completions,
    view.account?.accountId ?? '',
    now,
    view.zoneOf,
  ).filter(({ task }) => task.assigneeId === view.account?.accountId).length;
  return count > 0 ? (
    <Inset
      as="span"
      padX={1}
      className="absolute right-0 top-0 rounded-full bg-danger-fill text-caption text-on-danger"
      aria-label={count + ' tasks due'}
    >
      {count}
    </Inset>
  ) : null;
}
