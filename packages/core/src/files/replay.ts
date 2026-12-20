/**
 * The outcomes that repeat a stored commit.
 *
 * A retried mutation answers its stored outcome, and the answer must stay the
 * same as the first one, so the outcome cannot carry a flag. The use case
 * that finds the receipt, or finds that the workspace already holds every save
 * of the request, marks the outcome object here instead, and a caller that
 * must act on new commits only, such as the analytics observer, asks.
 * The set holds its objects weakly, so it never keeps an answer alive.
 */
const replayed = new WeakSet<object>();

/** Marks an outcome that no new commit produced, and answers it. */
export function replayedOutcome<T extends object>(outcome: T): T {
  replayed.add(outcome);
  return outcome;
}

/** Whether an outcome repeats a stored commit and not a new one. */
export function isReplayedOutcome(outcome: unknown): boolean {
  return (
    typeof outcome === 'object' && outcome !== null && replayed.has(outcome)
  );
}
