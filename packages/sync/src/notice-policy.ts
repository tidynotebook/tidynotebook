/** How often to ask whether the server offers notices. */
export const offerRetryMs = 5 * 60_000;

/** The most workspaces of one set, the bound of the contract. */
export const maxSubscribedWorkspaces = 1000;

/**
 * How long the engines read more often after a healthy stream is lost.
 *
 * It covers a reconnect that meets one connection with no answer: the first
 * delay, the connection timeout of the transport and the next delay. The end
 * bounds the reads that every device makes while a server is down.
 */
export const noticeRecoveryMs = 30_000;

/** What the notice stream is to the engines now. */
export type NoticeState = 'healthy' | 'recovering' | 'absent';

/**
 * The interval between sync passes.
 *
 * It has jitter while notices are healthy and while a lost stream comes back,
 * because every device can be in the same state at one moment.
 */
export function engineInterval(
  state: NoticeState,
  pollMs: number,
  random: () => number,
): number {
  if (state === 'absent') return pollMs;
  if (state === 'recovering') {
    const recoveryPollMs = 5_000;
    return Math.round(recoveryPollMs * (0.8 + 0.4 * random()));
  }
  const safetyMs = 5 * 60_000;
  return Math.round(safetyMs * (0.8 + 0.4 * random()));
}
