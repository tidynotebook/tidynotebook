const trialRecheckIntervalMs = 30000;

/** Bound retries with monotonic time across account adoption and focus. */
export function createTrialRecheck(read: () => void): (now: number) => number {
  let lastRequestAt: number | null = null;
  return (now) => {
    if (lastRequestAt !== null && now - lastRequestAt < trialRecheckIntervalMs)
      return Math.min(
        trialRecheckIntervalMs,
        trialRecheckIntervalMs - (now - lastRequestAt),
      );
    lastRequestAt = now;
    read();
    return trialRecheckIntervalMs;
  };
}
