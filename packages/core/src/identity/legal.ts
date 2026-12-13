/**
 * The legal documents that an account accepts (record 0120).
 *
 * The operator names the address and the version of the terms and of the
 * privacy notice. An installation with no documents asks for nothing. An
 * account stores the version of each that it accepted and the time. When the
 * operator raises a version, the account needs consent again before the
 * application opens.
 */
import { fail, ok, type Result } from '../files/model.ts';
import type { Actor } from './actor.ts';
import type { WorkspaceAdminStore } from '../workspaces/ports.ts';
import type { StoredInstallationSettings } from './installation-settings.ts';

/** One document: where a person reads it and its current version. */
export type LegalDocument = {
  readonly url: string;
  readonly version: string;
};

/** The two documents of an installation. */
export type LegalDocuments = {
  readonly terms: LegalDocument;
  readonly privacy: LegalDocument;
};

/** The versions that a person accepts, or accepted. */
export type ConsentVersions = {
  readonly termsVersion: string;
  readonly privacyVersion: string;
};

/** What an account accepted and when. */
export type ConsentRecord = ConsentVersions & {
  readonly acceptedAt: string;
};

/** The longest version text that the configuration accepts. */
export const maxLegalVersionLength = 64;

/** Whether a person gave consent to exactly the current versions. */
export function consentMatches(
  documents: LegalDocuments,
  given: ConsentVersions | null,
): boolean {
  return (
    given !== null &&
    given.termsVersion === documents.terms.version &&
    given.privacyVersion === documents.privacy.version
  );
}

/**
 * Whether an account needs to give consent before the application opens.
 *
 * An installation with no documents asks for nothing. Otherwise an account
 * that accepted nothing, or an older version of either document, needs to.
 */
export function consentRequired(
  documents: LegalDocuments | null,
  accepted: ConsentVersions | null,
): boolean {
  if (documents === null) return false;
  return !consentMatches(documents, accepted);
}

/**
 * The operations that a session keeps while its account needs consent
 * (record 0120).
 *
 * A person who does not accept a new version can still read the documents,
 * accept them, take the notes out, end the access of keys and agents, close
 * the paid plan and remove the account. Every other operation that a session
 * reaches answers `consent_required`. A personal key and an agent grant keep
 * their access, because the person accepted the documents that applied when
 * they made them. A new key or grant needs a session, so it needs consent
 * first. `apps/server/src/auth/consent-operations.test.ts` holds the list to
 * the contract.
 */
export const consentPendingOperations = [
  'signInWithPassword',
  'signInWithProvider',
  'signOut',
  'getAuthSession',
  'requestPasswordReset',
  'resetPassword',
  'listSessions',
  'revokeSession',
  'revokeOtherSessions',
  'listApiKeys',
  'revokeApiKey',
  'listConnectedApps',
  'revokeConnectedApp',
  'verifyAddress',
  'acceptLegalDocuments',
  'getAccount',
  'listWorkspaces',
  'inspectWorkspaceExport',
  'exportWorkspace',
  'openAccountPortal',
  // The notice stream, so the open application sees the consent of another
  // tab, and does not open the stream again and again.
  'openSyncNotices',
  'removeOwnAccount',
] as const;

/** Whether a session keeps one operation while its account needs consent. */
export function consentPendingKeeps(operationId: string): boolean {
  return consentPendingOperations.some((kept) => kept === operationId);
}

/** The versions that an account accepted, or `null` when none. */
export function readConsent(
  store: WorkspaceAdminStore,
  actor: Actor,
): Promise<Result<ConsentRecord | null>> {
  return store.account(actor, async (tx) => ok(await tx.consent()));
}

/**
 * Stores the consent of an account to the current documents.
 *
 * The versions that the person saw must be the current ones, so a page that
 * showed an older version cannot record consent to a newer one. The current
 * documents are read after the consent of the account is locked, and the
 * write replaces only the consent that the lock read. An accept that read
 * the documents before a new version therefore never replaces a consent to
 * that new version.
 */
export function acceptLegalDocuments(
  store: WorkspaceAdminStore,
  actor: Actor,
  /** The documents of the settings that the transaction read. */
  documents: (
    stored: StoredInstallationSettings,
  ) => Promise<LegalDocuments | null>,
  given: ConsentVersions,
): Promise<Result<void>> {
  return store.account(actor, async (tx) => {
    const held = await tx.lockConsent();
    // The settings come through this transaction, so an accept holds one
    // connection and many accepts at once cannot use up the pool.
    const current = await documents(await tx.installationSettings());
    if (current === null || !consentMatches(current, given))
      return fail('consent_required');
    if (held !== null && consentMatches(current, held)) return ok(undefined);
    if (await tx.replaceConsent(held, given)) return ok(undefined);
    // Two first accepts of one account race on the insert. The one that
    // loses still succeeds when the other stored the same versions.
    const stored = await tx.consent();
    return stored !== null && consentMatches(current, stored)
      ? ok(undefined)
      : fail('consent_required');
  });
}
