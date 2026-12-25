/**
 * When a background read of the server list may run again.
 *
 * A screen asks the server for the note list again when the window takes
 * focus and when the device comes back online. Both events fire as often as a
 * person switches windows, so the rule below bounds them: one read, then a
 * quiet period, then the next read.
 *
 * The rule is separate from what the screen shows. A read that runs in the
 * background never empties the list it already holds and never puts a
 * placeholder back on the screen, because the person is looking at the list
 * while it runs. Only the first read of a notes area has nothing to show.
 */

/** The quiet period between two background reads, in milliseconds. */
export const revalidateIntervalMs = 5000;

/**
 * Reports whether a background read may run now.
 *
 * `lastAt` is the clock reading of the previous read, or `null` when none has
 * run yet. A clock that moves backwards, which a manual change of the device
 * clock does, releases the quiet period instead of holding it forever.
 */
export function shouldRevalidate(
  lastAt: number | null,
  now: number,
  intervalMs: number = revalidateIntervalMs,
): boolean {
  return msUntilRevalidate(lastAt, now, intervalMs) === 0;
}

/**
 * How long the quiet period still holds a background read, in milliseconds.
 *
 * Zero means the read may run now. A larger number is the wait after which it
 * may run. The event that asked for the read does not come back on its own: a
 * person who returns to the window inside the quiet period switches windows
 * once, so a read that is only dropped would leave that person with a list
 * that no event refreshes. The caller therefore waits this long and then
 * reads.
 */
export function msUntilRevalidate(
  lastAt: number | null,
  now: number,
  intervalMs: number = revalidateIntervalMs,
): number {
  if (lastAt === null) return 0;
  if (now < lastAt) return 0;
  const waited = now - lastAt;
  return waited >= intervalMs ? 0 : intervalMs - waited;
}

/**
 * How long a full list lasts, in milliseconds: 50 to 70 minutes.
 *
 * A return to the page refreshes the list from the feed until then. `random`
 * is from 0 to 1. It spreads the reads, so that the devices that started at
 * one time do not all read at one time again.
 */
export function fullListAgeMs(random: number): number {
  return (50 + 20 * random) * 60_000;
}

/**
 * Whether a full list is too old. A clock that a person set back puts the end
 * further away than any list lasts, so that list is too old as well.
 */
export function isListExpired(expiresAt: number, now: number): boolean {
  return now >= expiresAt || expiresAt - now > fullListAgeMs(1);
}
