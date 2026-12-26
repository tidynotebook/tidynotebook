import { getCurrentAdapter } from '@better-auth/core/context';
import type { GenericEndpointContext } from '@better-auth/core';

const resetPrefix = 'reset-password:';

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
  const adapter = await getCurrentAdapter(context.context.adapter);
  await adapter.deleteMany({
    model: 'verification',
    where: [
      { field: 'value', value: link.value },
      { field: 'identifier', operator: 'starts_with', value: resetPrefix },
      { field: 'id', operator: 'ne', value: link.id },
    ],
  });
}
