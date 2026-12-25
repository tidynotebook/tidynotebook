/** The handler of the to-dos that a device gives back after a restore. */
import { requestValidator } from '@tidynotebook/api-contract';
import type { ReturnedTask, WorkspaceStore } from '@tidynotebook/core';
import { requireSessionActor } from '../auth/actor.ts';
import { RequestContractError, unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap } from '../plugins/register.ts';
import { storableText } from '../values.ts';
import { readText } from './files.ts';

type ReturnBody = {
  readonly deviceId: string;
  readonly tasks: readonly ReturnedTask[];
};

const returnBody = (body: unknown): body is ReturnBody =>
  requestValidator('returnTasks', 'body')?.(body) === true;

export function createTaskReturnHandlers(store: WorkspaceStore): HandlerMap {
  return {
    returnTasks: async (request) => {
      const { actor } = requireSessionActor(request);
      const body = storableText(request.body);
      if (!returnBody(body))
        throw new RequestContractError('body', [
          { path: '/tasks', message: 'The tasks are invalid.' },
        ]);
      const results = unwrapDomain(
        await store.transact(
          actor,
          readText(request.params, 'workspaceId'),
          (tx) => tx.tasks().takeBack(body.deviceId, body.tasks),
        ),
      );
      return {
        status: 200,
        mediaType: 'application/json',
        body: { results },
      };
    },
  };
}
