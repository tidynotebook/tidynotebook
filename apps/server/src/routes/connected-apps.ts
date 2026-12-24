import {
  listAppChanges,
  listConnectedApps,
  revokeConnectedApp,
  type WorkspaceAdminStore,
} from '@tidynotebook/core';
import { requireActor } from '../auth/actor.ts';
import { NotFoundError, unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { readProperty } from '../values.ts';
import { readParameter } from './accounts.ts';

const jsonMediaType = 'application/json';

/** With MCP authorization off, the account has no connected apps. */
export function createConnectedAppHandlers(
  store: WorkspaceAdminStore,
  mcpAuthorization: boolean,
): HandlerMap {
  return {
    listConnectedApps: async (request): Promise<HandlerResult> => {
      if (!mcpAuthorization) throw new NotFoundError();
      const apps = unwrapDomain(
        await listConnectedApps(store, requireActor(request).actor),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        headers: [['cache-control', 'no-store']],
        body: { apps },
      };
    },
    listConnectedAppChanges: async (request): Promise<HandlerResult> => {
      if (!mcpAuthorization) throw new NotFoundError();
      const cursor = readProperty(request.query, 'cursor');
      const limit = readProperty(request.query, 'limit');
      return {
        status: 200,
        mediaType: jsonMediaType,
        headers: [['cache-control', 'no-store']],
        body: unwrapDomain(
          await listAppChanges(
            store,
            requireActor(request).actor,
            readParameter(request, 'grantId'),
            {
              cursor: typeof cursor === 'string' ? cursor : null,
              limit: typeof limit === 'number' ? limit : null,
            },
          ),
        ),
      };
    },
    revokeConnectedApp: async (request): Promise<HandlerResult> => {
      if (!mcpAuthorization) throw new NotFoundError();
      unwrapDomain(
        await revokeConnectedApp(
          store,
          requireActor(request).actor,
          readParameter(request, 'grantId'),
        ),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        headers: [['cache-control', 'no-store']],
        body: { removed: true },
      };
    },
  };
}
