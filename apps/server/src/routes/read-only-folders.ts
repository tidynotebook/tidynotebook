/** HTTP adapter for the folders of a workspace that apps can only read. */
import {
  addReadOnlyFolder,
  listReadOnlyFolders,
  removeReadOnlyFolder,
  type ReadOnlyFolder,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { requireActor } from '../auth/actor.ts';
import { unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { readOptionalText, readText } from './files.ts';

function answer(folders: readonly ReadOnlyFolder[]): HandlerResult {
  return { status: 200, mediaType: 'application/json', body: { folders } };
}

export function createReadOnlyFolderHandlers(
  store: WorkspaceStore,
): HandlerMap {
  return {
    listReadOnlyFolders: async (request): Promise<HandlerResult> =>
      answer(
        unwrapDomain(
          await listReadOnlyFolders(
            store,
            requireActor(request).actor,
            readText(request.params, 'workspaceId'),
          ),
        ),
      ),

    addReadOnlyFolder: async (request): Promise<HandlerResult> =>
      answer(
        unwrapDomain(
          await addReadOnlyFolder(
            store,
            requireActor(request).actor,
            readText(request.params, 'workspaceId'),
            readText(request.body, 'path'),
            readOptionalText(request.body, 'movedFrom'),
          ),
        ),
      ),

    removeReadOnlyFolder: async (request): Promise<HandlerResult> =>
      answer(
        unwrapDomain(
          await removeReadOnlyFolder(
            store,
            requireActor(request).actor,
            readText(request.params, 'workspaceId'),
            readText(request.query, 'path'),
          ),
        ),
      ),
  };
}
