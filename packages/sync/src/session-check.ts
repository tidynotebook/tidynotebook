/** What one check of the session found, and what the person hears of it. */
import type { ServiceOutcome, SyncNotice } from './queue.ts';

/** What the session check reads of the account. */
type VerifiedSession = {
  readonly accountId: string;
  /** Whether the account must first accept the current legal documents. */
  readonly consentRequired?: boolean;
};

/**
 * What the engine needs from the network besides queue and snapshot reads.
 *
 * The session check runs before every cycle. A failed write followed by a
 * working read means a viewer downgrade; a failed read means lost access.
 */
export type SessionNetwork = {
  verifySession(signal: AbortSignal): Promise<ServiceOutcome<VerifiedSession>>;
};

/**
 * What one session check found.
 *
 * `other-account` means that the session of this browser belongs to another
 * account than the engine serves. `deferred` means that the check did not
 * reach an answer, and a later cycle asks again.
 */
export type SessionCheck =
  'ok' | 'paused' | 'other-account' | 'consent' | 'access-lost' | 'deferred';

/** The session state that the engine announces when it changes. */
export type SessionState = Exclude<SessionCheck, 'deferred'>;

/** The states in which sync waits for the person of this engine. */
export type PausedSession = 'paused' | 'other-account' | 'consent';

export function isPausedSession(check: SessionCheck): check is PausedSession {
  return check === 'paused' || check === 'other-account' || check === 'consent';
}

/** What the answer of the account read means for the engine of one account. */
export function sessionCheckOf(
  outcome: ServiceOutcome<VerifiedSession>,
  accountId: string,
): SessionCheck {
  if (outcome.ok) {
    if (outcome.value.accountId !== accountId) return 'other-account';
    return outcome.value.consentRequired === true ? 'consent' : 'ok';
  }
  const { status } = outcome.problem;
  if (status === 401) return 'paused';
  if (status === 408 || status === 429 || status >= 500) return 'deferred';
  return 'access-lost';
}

/** The notice of a session that does not serve the engine. */
function sessionNotice(state: Exclude<SessionState, 'ok'>): SyncNotice {
  if (!isPausedSession(state)) return { kind: 'access-lost' };
  return { kind: 'paused', reason: state === 'paused' ? 'session' : state };
}

/** Announces the session of one engine when its state changes. */
export function createSessionNews(announce: (notice: SyncNotice) => void): {
  readonly note: (state: SessionState) => void;
  /** The tab gave its lease back, or lost it. */
  readonly leaseLost: () => void;
} {
  let last: SessionState = 'ok';
  let repeats = false;
  return {
    note: (state) => {
      // The tab gives its lease back when it hears a pause, so an engine whose
      // tab took the lease again says the pause again.
      const again = repeats && isPausedSession(state);
      repeats = false;
      if (state === last && state !== 'consent' && !again) return;
      last = state;
      // A session that serves this engine again is news too. The person read
      // that sync waits, and nothing else may announce for a while.
      announce(state === 'ok' ? { kind: 'resumed' } : sessionNotice(state));
    },
    leaseLost: () => {
      repeats = true;
    },
  };
}
