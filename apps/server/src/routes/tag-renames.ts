/** HTTP adapter for the rename of a tag in all notes of a workspace. */
import type { FastifyRequest } from 'fastify';
import {
  listTagRenameExceptions,
  listTagRenames,
  previewTagRename,
  startTagRename,
  stepTagRename,
  type TagName,
  type TagRenameStore,
} from '@tidynotebook/core';
import { readTag, tagKey } from '@tidynotebook/markdown';
import { requireActor } from '../auth/actor.ts';
import { RequestContractError, unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { readOptionalText, readText } from './files.ts';

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

/** The file after which a page starts, or `null` for the first page. */
function readFileCursor(request: FastifyRequest): string | null {
  const cursor = readOptionalText(request.query, 'cursor');
  if (cursor !== null && !uuid.test(cursor))
    throw new RequestContractError('query', [
      { path: '/cursor', message: 'Use the next cursor from this list.' },
    ]);
  return cursor;
}

/**
 * The two names of a rename. A note can have a tag that nobody can type, such
 * as a colour in its front matter, so only the new name follows the rules.
 */
function readNames(
  part: 'query' | 'body',
  request: FastifyRequest,
): { readonly from: TagName; readonly to: TagName } {
  const old = readText(request[part], 'from').trim().replace(/^#/, '');
  const from = { name: old.normalize('NFC'), key: tagKey(old) };
  const to = readTag(readText(request[part], 'to'));
  if (to === null || from.name === '' || from.name === to.name)
    throw new RequestContractError(part, [
      {
        path: to === null ? '/to' : '/from',
        message:
          to === null
            ? 'Use letters, digits, - and _, with / between two levels.'
            : 'Use the name of another tag.',
      },
    ]);
  return { from, to };
}

export function createTagRenameHandlers(store: TagRenameStore): HandlerMap {
  const answer = (body: unknown): HandlerResult => ({
    status: 200,
    mediaType: 'application/json',
    body,
  });
  const scopeOf = (request: FastifyRequest) => ({
    actor: requireActor(request).actor,
    workspaceId: readText(request.params, 'workspaceId'),
  });
  return {
    previewTagRename: async (request): Promise<HandlerResult> => {
      const { actor, workspaceId } = scopeOf(request);
      const { from, to } = readNames('query', request);
      const { next, ...preview } = unwrapDomain(
        await previewTagRename(
          store,
          actor,
          workspaceId,
          from,
          to,
          readFileCursor(request),
        ),
      );
      return answer({ ...preview, nextCursor: next });
    },

    listTagRenames: async (request): Promise<HandlerResult> => {
      const { actor, workspaceId } = scopeOf(request);
      const renames = unwrapDomain(
        await listTagRenames(store, actor, workspaceId),
      );
      return answer({ renames });
    },

    startTagRename: async (request): Promise<HandlerResult> => {
      const { actor, workspaceId } = scopeOf(request);
      const { from, to } = readNames('body', request);
      const renameId = readText(request.body, 'renameId');
      return answer(
        unwrapDomain(
          await startTagRename(store, actor, workspaceId, renameId, from, to),
        ),
      );
    },

    stepTagRename: async (request): Promise<HandlerResult> => {
      const { actor, workspaceId } = scopeOf(request);
      const action = readText(request.body, 'action');
      return answer(
        unwrapDomain(
          await stepTagRename(
            store,
            actor,
            workspaceId,
            readText(request.params, 'renameId'),
            action === 'undo' ? 'undo' : 'rename',
          ),
        ),
      );
    },

    listTagRenameNotes: async (request): Promise<HandlerResult> => {
      const { actor, workspaceId } = scopeOf(request);
      const { notes, next } = unwrapDomain(
        await listTagRenameExceptions(
          store,
          actor,
          workspaceId,
          readText(request.params, 'renameId'),
          readFileCursor(request),
        ),
      );
      return answer({ notes, nextCursor: next });
    },
  };
}
