/** HTTP adapter for the accepted path-based backlink index. */
import {
  decodeFileCursor,
  encodeFileCursor,
  listBacklinks,
  listBacklinksPage,
  maxBacklinkPageSize,
  normalizePath,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { requireActor } from '../auth/actor.ts';
import { RequestContractError, unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { readProperty } from '../values.ts';
import { readOptionalText, readText } from './files.ts';

function readPosition(cursor: string, prefix: string) {
  const position = cursor.startsWith(prefix)
    ? decodeFileCursor(cursor.slice(prefix.length), 'path')
    : null;
  if (position === null || !normalizePath(position.key).ok)
    throw new RequestContractError('query', [
      {
        path: '/cursor',
        message: 'Use the next cursor from the backlink list for this file.',
      },
    ]);
  return { path: position.key, fileId: position.fileId };
}

/** Builds the backlink operation handler. */
export function createBacklinkHandlers(store: WorkspaceStore): HandlerMap {
  return {
    listBacklinks: async (request): Promise<HandlerResult> => {
      const actor = requireActor(request).actor;
      const workspaceId = readText(request.params, 'workspaceId');
      const fileId = readText(request.params, 'fileId');
      const cursor = readOptionalText(request.query, 'cursor');
      const limit = readProperty(request.query, 'limit');
      if (cursor === null && typeof limit !== 'number') {
        const backlinks = unwrapDomain(
          await listBacklinks(store, actor, workspaceId, fileId),
        );
        return {
          status: 200,
          mediaType: 'application/json',
          body: { backlinks },
        };
      }
      const prefix = `${workspaceId}.${fileId}.`;
      const page = unwrapDomain(
        await listBacklinksPage(
          store,
          actor,
          workspaceId,
          fileId,
          typeof limit === 'number' ? limit : maxBacklinkPageSize,
          cursor === null ? undefined : readPosition(cursor, prefix),
        ),
      );
      const nextCursor =
        page.next === null
          ? null
          : prefix +
            encodeFileCursor({
              sort: 'path',
              key: page.next.path,
              fileId: page.next.fileId,
            });
      return {
        status: 200,
        mediaType: 'application/json',
        body: { backlinks: page.backlinks, nextCursor },
      };
    },
  };
}
