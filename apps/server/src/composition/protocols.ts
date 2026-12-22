/** The maintained protocol libraries: MCP, sign-in and the notice stream. */
import { consentPendingKeeps, lockedAccountKeeps } from '@tidynotebook/core';
import type { FastifyInstance } from 'fastify';
import { toolCallListener } from '../analytics/observer.ts';
import { refuseLocked, type createIdentityAdapter } from '../auth/actor.ts';
import { createAuthProtocol } from '../auth/protocol/adapter.ts';
import { createMcpProtocol } from '../mcp/protocol.ts';
import type { ProtocolAdapter } from '../plugins/register.ts';
import { createSyncNoticesProtocol } from '../routes/sync-notices.ts';
import type { Authentication } from './authentication.ts';
import type { CompositionContext } from './context.ts';
import type { Realtime } from './realtime.ts';
import type { Stores } from './stores.ts';

export function protocolsOf(
  { config, options }: CompositionContext,
  parts: {
    readonly stores: Stores;
    readonly access: Authentication;
    readonly realtime: Realtime;
    readonly adapter: ReturnType<typeof createIdentityAdapter>;
    readonly app: () => FastifyInstance;
  },
): readonly ProtocolAdapter[] {
  const { stores, access, realtime, adapter, app } = parts;
  return [
    createMcpProtocol({
      config,
      identity: stores.identity,
      attempts: access.attempts,
      app,
      onToolCalled: toolCallListener(access.analytics),
      ...(options.mcpTools === undefined ? {} : { tools: options.mcpTools }),
    }),
    // A locked account, and an account that needs consent, keep the
    // identity operations of the library and not the change of the profile
    // or a new agent grant (records 0120, 0201).
    createAuthProtocol(
      config,
      access.auth.auth,
      async (request) => {
        const id = request.routeOptions.config.operationId;
        if (
          id === undefined ||
          (lockedAccountKeeps(id) && consentPendingKeeps(id))
        )
          return;
        const resolved = await adapter.resolveSession(request);
        if (resolved === null) return;
        refuseLocked(resolved.standing, id);
        await adapter.refuseWithoutConsent(resolved, id);
      },
      { pool: access.authPool, options: access.authOptions },
    ),
    createSyncNoticesProtocol({
      gateway: realtime.gateway,
      servedOrigins: config.servedOrigins,
    }),
  ];
}
