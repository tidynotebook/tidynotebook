/**
 * HTTP adapter for the favourites of a member.
 *
 * The favourites belong to the account of the session, so no operation here
 * reads an account from the request.
 */
import {
  changeFavorites,
  readFavorites,
  type Favorite,
  type FavoriteChange,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { requestValidator } from '@tidynotebook/api-contract';
import { requireActor } from '../auth/actor.ts';
import { unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { readText } from './files.ts';

function answer(items: readonly Favorite[]): HandlerResult {
  return { status: 200, mediaType: 'application/json', body: { items } };
}

function isChanges(
  body: unknown,
): body is { readonly changes: readonly FavoriteChange[] } {
  return requestValidator('changeFavorites', 'body')?.(body) === true;
}

export function createFavoriteHandlers(store: WorkspaceStore): HandlerMap {
  return {
    listFavorites: async (request): Promise<HandlerResult> => {
      const { actor } = requireActor(request);
      const workspaceId = readText(request.params, 'workspaceId');
      return answer(
        unwrapDomain(await readFavorites(store, actor, workspaceId)),
      );
    },

    changeFavorites: async (request): Promise<HandlerResult> => {
      const { actor } = requireActor(request);
      const workspaceId = readText(request.params, 'workspaceId');
      const { body } = request;
      if (!isChanges(body))
        throw new Error('The validated favorite changes have another shape.');
      return answer(
        unwrapDomain(
          await changeFavorites(store, actor, workspaceId, body.changes),
        ),
      );
    },
  };
}
