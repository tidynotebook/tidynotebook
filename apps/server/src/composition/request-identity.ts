/** The actor of a request, with the welcome note of a new account. */
import { requestValidator } from '@tidynotebook/api-contract';
import { requestActor, type createIdentityAdapter } from '../auth/actor.ts';
import { seedWelcomeNote } from '../auth/welcome-note.ts';
import { requestLogContext } from '../log-context.ts';
import { createServerLogger } from '../logging.ts';
import type { IdentityResolver } from '../plugins/register.ts';
import { readProperty } from '../values.ts';
import type { Stores } from './stores.ts';

export function resolverWithWelcomeNote(
  adapter: ReturnType<typeof createIdentityAdapter>,
  { content }: Stores,
): IdentityResolver {
  return async (request, operation) => {
    await adapter.resolver(request, operation);
    const resolved = requestActor(request);
    if (
      resolved === undefined ||
      resolved.standing !== 'active' ||
      resolved.sessionId === null
    )
      return;
    const workspaceId = readProperty(request.params, 'workspaceId');
    // Identity runs before route validation. Use the contract validator so
    // malformed parameters cannot start pending welcome note work.
    const validParams = requestValidator(operation.id, 'params');
    const personal = resolved.welcomeWorkspaceId;
    if (personal === undefined) return;
    if (
      operation.id !== 'listWorkspaces' &&
      (workspaceId !== personal || validParams?.(request.params) !== true)
    )
      return;
    await seedWelcomeNote(content, resolved.actor.accountId, personal, (code) =>
      createServerLogger(request.log)
        .bind(requestLogContext(request))
        .emit(
          code === 'unexpected'
            ? 'welcome_note.failed'
            : 'welcome_note.refused',
          { code },
        ),
    );
  };
}
