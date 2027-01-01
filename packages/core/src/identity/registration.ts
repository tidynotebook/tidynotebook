/**
 * The rules of registration and of an invitation.
 *
 * An account comes in through one registration path. This module holds the
 * checks that the transport and the operator commands share before they call
 * that path, and the defaults that the configuration starts from. The
 * database function behind `RegistrationStore.register` refuses the same
 * calls again, so a caller that skips a check here is still refused.
 */
import { fail, ok, type Result } from '../files/model.ts';
import type { RegistrationRequest, RegistrationStore } from './ports.ts';
import { newAccountSettingsHold } from './controls.ts';
import { workspaceInvitationWrite } from '../workspaces/collaboration.ts';

/**
 * The shape of an invitation token: 32 random bytes in base64url, with no
 * padding. The contract states the same pattern.
 */
export const invitationTokenPattern = /^[A-Za-z0-9_-]{43}$/;

/** The longest sign-in address. The contract states the same bound. */
export const maxEmailLength = 320;

/** How long an invitation stays valid when the configuration names nothing. */
export const defaultInvitationLifetimeHours = 7 * 24;

/** The longest lifetime that the configuration accepts: one year. */
export const maxInvitationLifetimeHours = 365 * 24;

/** The byte limit of a new account when the configuration names nothing. */
export const defaultAccountLimitBytes = 5n * 1000n * 1000n * 1000n;

export { maxAccountLimitBytes } from './controls.ts';

/** The name of the workspace that every new account starts with. */
export const personalWorkspaceName = 'Personal';

/**
 * The one written form of a sign-in address, or `null` for a text that is not
 * one.
 *
 * An address is compared in lower case everywhere, so an invitation binds the
 * address that the identity user stores. The check is the shape only; the
 * contract validates the format before a value reaches this function.
 */
export function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > maxEmailLength) return null;
  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@') || at === email.length - 1)
    return null;
  return email;
}

/** The instant at which an invitation made now expires, as ISO 8601. */
export function invitationExpiry(now: Date, lifetimeHours: number): string {
  return new Date(now.getTime() + lifetimeHours * 60 * 60 * 1000).toISOString();
}

/** Whether an invitation still opens anything at one instant. */
export function invitationState(
  invitation: { readonly expiresAt: string },
  now: Date,
): 'pending' | 'expired' {
  return Date.parse(invitation.expiresAt) > now.getTime()
    ? 'pending'
    : 'expired';
}

/**
 * Makes one account through the one registration path.
 *
 * An expired, used, revoked, or unknown token answers `invitation_invalid`.
 * An open workspace invitation can answer `collaboration_off`.
 * A refused first run answers `forbidden`.
 */
export async function registerAccount(
  store: RegistrationStore,
  request: RegistrationRequest,
): Promise<Result<string>> {
  if (
    request.ground.kind === 'invitation' &&
    !/^[0-9a-f]{64}$/.test(request.ground.tokenDigest)
  )
    return fail('invitation_invalid');
  if (!newAccountSettingsHold(request.newAccount)) return fail('forbidden');
  const written = await workspaceInvitationWrite(() => store.register(request));
  if (!written.ok) return written;
  const accountId = written.value;
  if (accountId !== null) return ok(accountId);
  if (request.ground.kind === 'open') return fail('registration_closed');
  return fail(
    request.ground.kind === 'invitation' ? 'invitation_invalid' : 'forbidden',
  );
}

/** How long a pending account waits for its verification, by default. */
export const defaultPendingAccountHours = 24;

/** The longest wait that the configuration accepts for a pending account. */
export const maxPendingAccountHours = 7 * 24;

/** What an identity user of an address already is, for an open sign-up. */
export type ExistingIdentity = {
  /** Whether an account links the identity user. */
  readonly linked: boolean;
};

/**
 * What an open sign-up does for one address.
 *
 * A new address gets a pending account. An identity user that no account
 * links is a pending account or a failed attempt, and a new sign-up replaces
 * it with its password, so a person who signed up first with the address of
 * another person keeps nothing. An address that an account links gets a
 * message to its owner and nothing else. The caller answers the same in
 * every case.
 */
export function openSignUpAction(
  existing: ExistingIdentity | null,
): 'create' | 'replace' | 'notify' {
  if (existing === null) return 'create';
  return existing.linked ? 'notify' : 'replace';
}

/**
 * The address that a valid invitation binds, or its refusal. A person who made
 * the account and lost the answer learns that the account exists.
 */
export async function readInvitation(
  store: RegistrationStore,
  tokenDigest: string,
): Promise<Result<string>> {
  if (!/^[0-9a-f]{64}$/.test(tokenDigest)) return fail('invitation_invalid');
  const email = await store.invitationAddress(tokenDigest);
  if (email !== null) return ok(email);
  return fail(
    (await store.invitationUsed(tokenDigest))
      ? 'invitation_used'
      : 'invitation_invalid',
  );
}

/**
 * What the installation has of the parts that open registration needs.
 *
 * A published origin is not one of them. With none, the application origin
 * serves the reader path.
 */
export type OpenRegistrationReadiness = {
  /** A mail transport, so a verification link can reach an address. */
  readonly mail: boolean;
  /** The terms and the privacy notice. */
  readonly legalDocuments: boolean;
};

/** One part that open registration needs. */
export type OpenRegistrationPart = 'mail' | 'legal-documents';

/** The parts that the installation lacks for open registration. */
export function openRegistrationMissing(
  readiness: OpenRegistrationReadiness,
): readonly OpenRegistrationPart[] {
  const missing: OpenRegistrationPart[] = [];
  if (!readiness.mail) missing.push('mail');
  if (!readiness.legalDocuments) missing.push('legal-documents');
  return missing;
}
