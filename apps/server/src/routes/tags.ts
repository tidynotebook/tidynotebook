/** HTTP adapter for the tags of the live notes of a workspace. */
import type { FastifyRequest } from 'fastify';
import {
  listTaggedNotes,
  listTags,
  type TagStore,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { tagKey } from '@tidynotebook/markdown';
import { renameTagInText } from '@tidynotebook/storage-server';
import { requireActor } from '../auth/actor.ts';
import { RequestContractError, unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { readProperty } from '../values.ts';
import { readOptionalText, readText } from './files.ts';
import { readPathCursor, writePathCursor } from './path-cursor.ts';
import { createTagRenameHandlers } from './tag-renames.ts';

function limitOf(request: FastifyRequest): number | undefined {
  const limit = readProperty(request.query, 'limit');
  return typeof limit === 'number' ? limit : undefined;
}

// The lists have different prefixes, so the cursor of one is wrong for another.
export const tagListPrefix = (workspaceId: string) => `${workspaceId}.tags.`;
export const taggedNotePrefix = (workspaceId: string, key: string) =>
  `${workspaceId}.notes.${encodeURIComponent(key)}.`;

/** The key after which a page of tags starts. PostgreSQL refuses a null byte. */
export function readTagCursor(prefix: string, cursor: string): string {
  let key = '';
  try {
    if (cursor.startsWith(prefix))
      key = decodeURIComponent(cursor.slice(prefix.length));
  } catch {
    key = '';
  }
  if (key === '' || key.includes('\0'))
    throw new RequestContractError('query', [
      {
        path: '/cursor',
        message: 'Use the next cursor from the tag list of this workspace.',
      },
    ]);
  return key;
}

export function createTagHandlers(
  store: TagStore & WorkspaceStore,
): HandlerMap {
  return {
    ...createTagRenameHandlers({ ...store, renameTag: renameTagInText }),

    listTags: async (request): Promise<HandlerResult> => {
      const { actor } = requireActor(request);
      const workspaceId = readText(request.params, 'workspaceId');
      const cursor = readOptionalText(request.query, 'cursor');
      const prefix = tagListPrefix(workspaceId);
      const { tags, next, notesToRead } = unwrapDomain(
        await listTags(store, actor, workspaceId, {
          limit: limitOf(request),
          after: cursor === null ? undefined : readTagCursor(prefix, cursor),
        }),
      );
      return {
        status: 200,
        mediaType: 'application/json',
        body: {
          tags: tags.map(({ name, notes }) => ({ name, notes })),
          nextCursor: next === null ? null : prefix + encodeURIComponent(next),
          notesToRead,
        },
      };
    },

    listTaggedNotes: async (request): Promise<HandlerResult> => {
      const { actor } = requireActor(request);
      const workspaceId = readText(request.params, 'workspaceId');
      const key = tagKey(readText(request.query, 'tag').replace(/^#/, ''));
      const cursor = readOptionalText(request.query, 'cursor');
      const prefix = taggedNotePrefix(workspaceId, key);
      const { notes, next, notesToRead } = unwrapDomain(
        await listTaggedNotes(store, actor, workspaceId, key, {
          limit: limitOf(request),
          after:
            cursor === null
              ? undefined
              : readPathCursor(
                  prefix,
                  cursor,
                  'Use the next cursor from the note list of this tag.',
                ),
        }),
      );
      return {
        status: 200,
        mediaType: 'application/json',
        body: {
          notes,
          nextCursor: next === null ? null : writePathCursor(prefix, next),
          notesToRead,
        },
      };
    },
  };
}
