/** How often to ask whether the server offers notices. */
export const offerRetryMs = 5 * 60_000;

/** The most workspaces of one set, the bound of the contract. */
export const maxSubscribedWorkspaces = 1000;

/** The interval between sync passes, with jitter while notices are healthy. */
export function engineInterval(
  healthy: boolean,
  pollMs: number,
  random: () => number,
): number {
  if (!healthy) return pollMs;
  const safetyMs = 5 * 60_000;
  return Math.round(safetyMs * (0.8 + 0.4 * random()));
}
