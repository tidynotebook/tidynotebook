/** What the account of a hosted service reads about its plan and its lock. */
import type { AccountControls } from '@tidynotebook/core';
import { readProperty } from '../values.ts';

/** The plan that an administrator of a hosted service has. */
export const administratorPlan = {
  id: 'manual',
  state: 'active',
  actions: [],
} as const;

type LockFacts = Pick<
  AccountControls,
  'standing' | 'removalAt' | 'trialState' | 'revision'
>;

/**
 * Whether only support can unlock the account.
 *
 * A lock of billing comes with a plan or with a removal time, and the end of a
 * trial has its own state. A new account can start locked and has its first
 * revision. Another lock was set by hand, so a payment does not end it.
 */
function lockNeedsSupport(controls: LockFacts, plan: unknown): boolean {
  return (
    controls.standing === 'locked' &&
    controls.removalAt === null &&
    controls.trialState !== 'expired' &&
    controls.revision > 1 &&
    plan === null
  );
}

/** The members of the account that only a hosted service answers. */
export function hostedAccountBody(
  controls: LockFacts,
  /** The plan of the current controls, or `null` when billing gave none. */
  plan: unknown,
  supportUrl: string | null,
): Record<string, unknown> {
  const actions = readProperty(plan, 'actions');
  return {
    hostedPlan: {
      id: readProperty(plan, 'id') ?? 'unavailable',
      canUpgrade: Array.isArray(actions) && actions.includes('upgrade'),
    },
    ...(lockNeedsSupport(controls, plan)
      ? { supportLock: { url: supportUrl } }
      : {}),
  };
}
