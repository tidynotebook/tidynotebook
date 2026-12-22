/** The longest wait after a server answered that it offers no notices. */
export const offerRetryMs = 5 * 60_000;

/** The longest wait after no server answered. */
export const unansweredRetryMs = 15_000;

/**
 * The wait before a tab asks again whether the server offers notices.
 *
 * `asked` counts the questions with no stream after them. A server that starts
 * or stops offers no notices for a moment, so the first waits are short after
 * each answer. Half of a wait is random, because the tabs that wait for one
 * server must not ask it at one moment when it returns.
 */
export function offerRetryDelay(
  asked: number,
  longestMs: number,
  random: () => number,
): number {
  const wait = Math.min(longestMs, 2_000 * 2 ** asked);
  return Math.round(wait * (0.5 + 0.5 * random()));
}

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
