import type { OperationId } from '@tidynotebook/api-contract';

/**
 * The attempt limit group of one operation, or `null` for no limit.
 *
 * A name here turns the limit on for that operation, and the plugin appends
 * the name to the attempt key, so two operations of one name ask about one
 * key. `attempt-store.ts` is the store that answers that key from
 * one counter, whichever route asked, so a name here is one bucket. The two
 * operations that take the password of a published link share theirs, and so
 * do the two of the setup screen and the two of an invitation.
 */
export function throttleGroup(id: OperationId): string | null {
  if (id === 'getSetupStatus' || id === 'createOwner') return 'setup';
  if (id === 'unlockPublishedLink' || id === 'openPublishedPage')
    return 'published';
  // The two operations that take an invitation token share one bucket, so a
  // guess at a token costs the same attempt on either.
  if (id === 'readInvitation' || id === 'registerAccount') return 'invitation';
  // The removal of an own account takes the password again, like a sign-in.
  if (id === 'removeOwnAccount') return 'password';
  // An import and an export share one bucket of the account. The parts of an
  // import do not count: an import sends many, and only the start and the
  // completion of one begin work of their own.
  if (
    id === 'startWorkspaceImport' ||
    id === 'completeWorkspaceImport' ||
    id === 'exportWorkspace'
  )
    return 'archive';
  // A large export needs one check for each part, so the checks have a bucket
  // of their own and never use the attempts of the downloads.
  if (id === 'inspectWorkspaceExport') return 'archive-check';
  // A report counts per client address and per /64 prefix.
  if (id === 'reportPublishedLink') return 'report';
  // A sign-up and its verification count the same way.
  if (
    id === 'signUpAccount' ||
    id === 'readVerification' ||
    id === 'verifyAddress' ||
    id === 'getSignUpChallenge'
  )
    return 'signup';
  return null;
}
