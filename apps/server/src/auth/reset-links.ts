import type { GenericEndpointContext } from '@better-auth/core';
import {
  getCurrentAdapter,
  runWithTransaction,
} from '@better-auth/core/context';
import type { Auth, BetterAuthOptions } from 'better-auth';

type Adapter<Options extends BetterAuthOptions> = Awaited<
  Auth<Options>['$context']
>['adapter'];

const resetPrefix = 'reset-password:';

/**
 * The path of the page that takes a new password. The router of the web
 * application serves the same path.
 */
export const resetPasswordPath = '/reset-password';

/** The link of one password reset, with the token in the fragment. */
export function resetPasswordLink(origin: string, token: string): string {
  return `${origin}${resetPasswordPath}#${token}`;
}

/** Removes the reset links of one person, other than the link in use. */
async function removeResetLinks<Options extends BetterAuthOptions>(
  adapter: Adapter<Options>,
  authUserId: string,
  usedId?: string,
): Promise<void> {
  const current = await getCurrentAdapter(adapter);
  await current.deleteMany({
    model: 'verification',
    where: [
      { field: 'value', value: authUserId },
      { field: 'identifier', operator: 'starts_with', value: resetPrefix },
      ...(usedId === undefined
        ? []
        : [{ field: 'id', operator: 'ne' as const, value: usedId }]),
    ],
  });
}

/**
 * Sets the password of a person without a reset link, and ends the sessions
 * and the reset links of the old one.
 */
export async function replacePassword<Options extends BetterAuthOptions>(
  auth: Pick<Auth<Options>, '$context'>,
  authUserId: string,
  hash: string,
): Promise<void> {
  const { adapter, internalAdapter } = await auth.$context;
  await runWithTransaction(adapter, async () => {
    await internalAdapter.updatePassword(authUserId, hash);
    await internalAdapter.deleteUserSessions(authUserId);
    await removeResetLinks<Options>(adapter, authUserId);
  });
}

/**
 * Keeps one reset link for each use.
 *
 * The library calls this in the transaction of the reset, so all of it holds
 * or none. It also calls it for each expired link that it cleans up.
 */
export async function removeOtherResetLinks(
  link: { id: string; identifier: string; value: string; expiresAt: Date },
  context: GenericEndpointContext | null,
): Promise<void> {
  if (
    context === null ||
    !link.identifier.startsWith(resetPrefix) ||
    link.expiresAt <= new Date()
  )
    return;
  await removeResetLinks(context.context.adapter, link.value, link.id);
}
