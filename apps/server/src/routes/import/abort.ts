import type { FastifyReply, FastifyRequest } from 'fastify';
import { importAttemptPrefix, importKey } from '@tidynotebook/storage-server';
import { ImportStateError } from '../../plugins/problem.ts';
import type { HandlerResult } from '../../plugins/register.ts';
import { readText } from '../files.ts';
import { importStorageFailure } from './failures.ts';
import {
  changeImportUpload,
  closeImportIntake,
  type ImportService,
  writer,
} from './intake.ts';
import { removeImportObjects, removeRetiredIntake } from './remove.ts';
import { accountEndSends, countImportSend } from './sends.ts';

export async function abortImport(
  { store, attachments, jobs, attempts, multipartDelayMs }: ImportService,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<HandlerResult> {
  const { actor, workspaceId } = writer(request);
  const importId = readText(request.params, 'importId');
  const key = importKey(workspaceId, actor.accountId, importId);
  const { objects } = attachments;
  await countImportSend(
    attempts,
    reply,
    `aborts:${actor.accountId}`,
    accountEndSends,
  );
  await changeImportUpload(
    jobs,
    request,
    reply,
    actor.accountId,
    async (lease) => {
      await closeImportIntake(
        store,
        actor,
        workspaceId,
        importId,
        lease,
        false,
      );
      try {
        await removeRetiredIntake(
          objects,
          jobs,
          key,
          lease.signal,
          multipartDelayMs,
          'cancel',
        );
        await removeImportObjects(
          objects,
          jobs,
          importAttemptPrefix(workspaceId, actor.accountId, importId),
          lease.signal,
          lease.assertHeld,
        );
      } catch (error) {
        throw new ImportStateError(
          importStorageFailure(error),
          'import_closed',
        );
      }
    },
  );
  return {
    status: 200,
    mediaType: 'application/json',
    body: { removed: true },
  };
}
