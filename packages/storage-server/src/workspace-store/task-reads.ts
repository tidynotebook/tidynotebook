import {
  authorize,
  fail,
  ok,
  type Task,
  type TaskCompletion,
  type TaskListQuery,
  type TaskRepository,
} from '@notesapp/core';
import type { RepositoryContext } from './context.ts';
import { taskProjection, completionProjection } from './task-projections.ts';
import { membershipRepository } from './membership-repository.ts';

function unpackCursor(value: string | null): string[] | undefined {
  if (value === null) return [];
  try {
    const parts: unknown = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    );
    if (
      Array.isArray(parts) &&
      parts.length &&
      parts.every((p: unknown) => typeof p === 'string')
    )
      return parts;
  } catch {
    return undefined;
  }
  return undefined;
}
function page<T>(rows: readonly { item: T; key: string[] }[], limit: number) {
  const last = rows[limit - 1];
  return {
    items: rows.slice(0, limit).map((row) => row.item),
    nextCursor:
      rows.length > limit && last
        ? Buffer.from(JSON.stringify(last.key)).toString('base64url')
        : null,
  };
}

const today =
  "(current_timestamp at time zone coalesce(clock.zone,'UTC'))::date";
const predicates = {
  inbox: 't.due_date is null',
  today: `t.due_date <= ${today}`,
  upcoming: `t.due_date > ${today}`,
  assignedToMe: 't.assignee_id = $2',
  assignedToOthers: 't.assignee_id is not null and t.assignee_id <> $2',
  trash: 't.trashed_at is not null',
};
const clockJoin =
  'left join lateral notesapp_task_clock(t.workspace_id,t.assignee_id,t.created_by) clock on true';
export function taskReads(
  ctx: RepositoryContext,
): Pick<TaskRepository, 'get' | 'list' | 'count' | 'completions'> {
  const { client, actor, workspaceId } = ctx;
  async function permitted(all: boolean) {
    const role = await membershipRepository(ctx).role(actor.accountId);
    if (!role || !authorize(actor, workspaceId, role, 'read').ok) return null;
    return all
      ? actor.grants
          .filter((g) => g.actions.includes('read'))
          .map((g) => g.workspaceId)
      : [workspaceId];
  }
  return {
    async get(id) {
      if (!(await permitted(false))) return fail('forbidden');
      const rows = await client.query<{ task: Task }>(
        `select ${taskProjection} || jsonb_strip_nulls(jsonb_build_object('createdAt', e.at)) as task
        from tasks t
        left join task_events e on e.workspace_id=t.workspace_id and e.task_id=t.id and e.revision=1 and e.command='create'
        where t.workspace_id=$1 and t.id=$2`,
        [workspaceId, id],
      );
      const task = rows.rows[0]?.task;
      return task ? ok(task) : fail('not_found');
    },
    async list(q: TaskListQuery) {
      const spaces = await permitted(
        q.all && q.list !== 'inbox' && q.list !== 'trash',
      );
      if (!spaces) return fail('forbidden');
      const cursor = unpackCursor(q.cursor);
      if (!cursor) return fail('invalid_content');
      const open =
        q.list === 'trash' ? 'true' : "t.trashed_at is null and t.state='open'";
      const timeColumns =
        q.list === 'inbox'
          ? ''
          : "coalesce(t.due_date::text,'9999-12-31'),coalesce(t.due_time,'24:00'),";
      const clock =
        q.list === 'today' || q.list === 'upcoming' ? clockJoin : '';
      const rows = await client.query<{ item: Task; key: string[] }>(
        `select item,key from (
        select ${taskProjection} as item,array[${timeColumns}t.priority::text,t.position,t.workspace_id::text,t.id::text] as key
        from tasks t ${clock}
        where t.workspace_id=any($1::uuid[]) and $2::uuid is not null and ${open} and ${predicates[q.list]}) candidates
        where key collate "C" > $3::text[] order by key collate "C" limit $4`,
        [spaces, actor.accountId, cursor, q.limit + 1],
      );
      const result = page(rows.rows, q.limit);
      return ok({ tasks: result.items, nextCursor: result.nextCursor });
    },
    async count(all) {
      const spaces = await permitted(all);
      if (!spaces) return fail('forbidden');
      const rows = await client.query<{ total: number }>(
        `select count(*)::int as total from tasks t ${clockJoin}
       where t.workspace_id=any($1::uuid[]) and t.assignee_id=$2 and t.trashed_at is null and t.state='open' and t.due_date <= ${today}`,
        [spaces, actor.accountId],
      );
      return ok(rows.rows[0]?.total ?? 0);
    },
    async completions(q) {
      const spaces = await permitted(false);
      if (!spaces) return fail('forbidden');
      const cursor = unpackCursor(q.cursor);
      if (!cursor || (cursor.length !== 0 && cursor.length !== 2))
        return fail('invalid_content');
      const rows = await client.query<{
        item: { task: Task; completion: TaskCompletion };
        key: string[];
      }>(
        `select item,key from (
        select jsonb_build_object('task',${taskProjection},'completion',${completionProjection}) as item,
          array[to_char(c.completed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'),c.id::text] as key
          from task_completions c join tasks t on t.workspace_id=c.workspace_id and t.id=c.task_id
          where c.workspace_id=any($1::uuid[]) and t.trashed_at is null) candidates
        where ($2::text[]='{}' or key collate "C"<$2) order by key collate "C" desc limit $3`,
        [spaces, cursor, q.limit + 1],
      );
      return ok(page(rows.rows, q.limit));
    },
  };
}
