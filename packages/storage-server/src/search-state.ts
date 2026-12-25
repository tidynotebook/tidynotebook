/** What this process remembers of its last searches. It holds no answer. */

/**
 * How long a workspace uses the text index alone after a search that took too
 * long. A database with too much work must not do each search two times.
 */
const restMs = 10_000;

/**
 * How many searches by words run at the same time. Each one needs much of the
 * processor of the database, so more of them would make the saves slow.
 */
const mostAtOnce = 4;
let running = 0;

/**
 * A search that waits for a place holds a connection to the database, so only
 * two of them wait, and the saves keep connections for themselves.
 */
const mostWaiting = 2;
const waitMs = 500;
const waiting = new Set<() => void>();

/** Takes a place for a search by words. A `patient` search waits for one. */
export async function startWords(patient: boolean): Promise<boolean> {
  if (running < mostAtOnce) {
    running += 1;
    return true;
  }
  if (!patient || waiting.size >= mostWaiting) return false;
  return new Promise((resolve) => {
    const start = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      waiting.delete(start);
      resolve(false);
    }, waitMs);
    waiting.add(start);
  });
}

/** Gives a place back, or gives it to the search that waits longest. */
export function endWords(): void {
  const [next] = waiting;
  if (next === undefined) {
    running -= 1;
    return;
  }
  waiting.delete(next);
  next();
}

/** The workspaces that rest, each with the end of its rest. */
const resting = new Map<string, number>();
const stopped = new Set<string>();
const stale = new Set<string>();

export function rests(workspaceId: string): boolean {
  const end = resting.get(workspaceId);
  if (end === undefined) return false;
  if (performance.now() < end) return true;
  resting.delete(workspaceId);
  return false;
}

/** Notes that a search of the workspace took too long. */
export function markStopped(workspaceId: string): void {
  resting.set(workspaceId, performance.now() + restMs);
  stopped.add(workspaceId);
}

/** Notes that a search found a note whose words are not read yet. */
export function markStale(workspaceId: string): void {
  stale.add(workspaceId);
}

/** What the last searches of a workspace noted, one time. */
export const takeMarks = (workspaceId: string) => ({
  stopped: stopped.delete(workspaceId),
  stale: stale.delete(workspaceId),
});
