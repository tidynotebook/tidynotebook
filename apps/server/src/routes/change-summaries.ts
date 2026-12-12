import {
  listWorkspaceChanges,
  type ChangePosition,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { readableAreas, requireActor } from '../auth/actor.ts';
import type { HandlerMap } from '../plugins/register.ts';
import {
  DomainProblemError,
  RequestContractError,
  unwrapDomain,
} from '../plugins/problem.ts';
import { readProperty } from '../values.ts';
import { readOptionalText, readText } from './files.ts';

const entityKinds: readonly NonNullable<ChangePosition['tail']>['kind'][] = [
  'file',
  'task',
  'task_completion',
  'task_reopen',
  'task_purge',
];

function readCursor(value: string, workspaceId: string, area: string) {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(decoded) || decoded.length !== 6) return null;
  const fields: readonly unknown[] = decoded;
  const [workspace, scope, cursor, since, entity, id] = fields;
  if (
    workspace !== workspaceId ||
    scope !== area ||
    typeof cursor !== 'string' ||
    !/^\d{1,19}$/.test(cursor) ||
    (since !== null &&
      (typeof since !== 'string' || !Number.isFinite(Date.parse(since))))
  )
    return null;
  if (entity === null && id === null) return { after: { cursor }, since };
  const kind = entityKinds.find((entry) => entry === entity);
  if (
    !kind ||
    typeof id !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
  )
    return null;
  return { after: { cursor, tail: { kind, id } }, since };
}

export function createChangeSummaryHandlers(store: WorkspaceStore): HandlerMap {
  return {
    listWorkspaceChanges: async (request) => {
      const { actor } = requireActor(request);
      const workspaceId = readText(request.params, 'workspaceId');
      const requested = readOptionalText(request.query, 'area');
      const allowed = readableAreas(request);
      const areas = {
        notes: requested !== 'tasks' && allowed.notes,
        tasks: requested !== 'notes' && allowed.tasks,
      };
      if (!areas.notes && !areas.tasks)
        throw new DomainProblemError({ code: 'forbidden', fileIds: [] });
      const area =
        areas.notes && areas.tasks ? 'all' : areas.notes ? 'notes' : 'tasks';
      const cursor = readOptionalText(request.query, 'cursor');
      let since = readOptionalText(request.query, 'since');
      let after: ChangePosition | null = null;
      if (cursor !== null) {
        const parsed = readCursor(cursor, workspaceId, area);
        if (!parsed || since !== null)
          throw new RequestContractError('query', [
            {
              path: '/cursor',
              message:
                'Use nextCursor from the same workspace and area without since.',
            },
          ]);
        ({ after, since } = parsed);
      }
      const size = readProperty(request.query, 'limit');
      const limit = typeof size === 'number' ? size : 100;
      const page = unwrapDomain(
        await listWorkspaceChanges(store, actor, workspaceId, {
          after,
          since,
          areas,
          limit,
        }),
      );
      const nextCursor = Buffer.from(
        JSON.stringify([
          workspaceId,
          area,
          page.next.cursor,
          page.hasMore ? since : null,
          page.next.tail?.kind ?? null,
          page.next.tail?.id ?? null,
        ]),
      ).toString('base64url');
      return {
        status: 200,
        mediaType: 'application/json',
        headers: [['cache-control', 'private, no-store']],
        body: {
          workspaceId,
          area,
          changes: page.changes,
          nextCursor,
          hasMore: page.hasMore,
        },
      };
    },
  };
}
