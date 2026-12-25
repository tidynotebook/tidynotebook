/**
 * The questions of a device after its server came back from a backup: which
 * versions the server has, and what it makes of the to-dos that the device
 * kept.
 */
import type { FastifyRequest } from 'fastify';
import { requestValidator } from '@tidynotebook/api-contract';
import {
  checkVersions,
  type FileVersion,
  type ReturnedTask,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { requireSessionActor } from '../auth/actor.ts';
import { RequestContractError, unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { storableText } from '../values.ts';
import { readText } from './files.ts';

const isVersionsBody = (
  body: unknown,
): body is { readonly versions: readonly FileVersion[] } =>
  requestValidator('checkVersions', 'body')?.(body) === true;

const isReturnBody = (
  body: unknown,
): body is {
  readonly deviceId: string;
  readonly tasks: readonly ReturnedTask[];
} => requestValidator('returnTasks', 'body')?.(body) === true;

const invalid = (path: string, message: string) =>
  new RequestContractError('body', [{ path, message }]);

const answer = (body: Record<string, unknown>): HandlerResult => ({
  status: 200,
  mediaType: 'application/json',
  body,
});

/** The contract also accepts the year 0 and a leap second, which are no dates here. */
const isStorableTime = (value: string | undefined): boolean =>
  value === undefined || new Date(value).getUTCFullYear() > 0;

export const hasStorableTimes = ({
  createdAt,
  completions,
}: {
  readonly createdAt?: string;
  readonly completions: readonly { readonly completedAt: string }[];
}): boolean =>
  [createdAt, ...completions.map(({ completedAt }) => completedAt)].every(
    isStorableTime,
  );

const workspaceOf = (request: FastifyRequest): string =>
  readText(request.params, 'workspaceId');

export function createLostWorkHandlers(store: WorkspaceStore): HandlerMap {
  return {
    checkVersions: async (request) => {
      const { actor } = requireSessionActor(request);
      const { body } = request;
      if (!isVersionsBody(body))
        throw invalid('/versions', 'The versions are invalid.');
      const states = unwrapDomain(
        await checkVersions(store, actor, workspaceOf(request), body.versions),
      );
      return answer({ states });
    },

    returnTasks: async (request) => {
      const { actor } = requireSessionActor(request);
      const body = storableText(request.body);
      if (!isReturnBody(body))
        throw invalid('/tasks', 'The tasks are invalid.');
      if (!body.tasks.every(hasStorableTimes))
        throw invalid('/tasks', 'A time of a task is invalid.');
      const results = unwrapDomain(
        await store.transact(actor, workspaceOf(request), (tx) =>
          tx.tasks().takeBack(body.deviceId, body.tasks),
        ),
      );
      return answer({ results });
    },
  };
}
