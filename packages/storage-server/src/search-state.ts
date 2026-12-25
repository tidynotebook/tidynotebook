/** What this process remembers of its last searches. It holds no answer. */
import { AsyncLocalStorage } from 'node:async_hooks';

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

const sharedWait = new AsyncLocalStorage<{ leftMs: number }>();

/**
 * Lets all the searches of `work` wait together no longer than one search
 * alone. A search of a whole account searches many workspaces in turn.
 */
export const shareSearchWait = <T>(work: () => Promise<T>): Promise<T> =>
  sharedWait.run({ leftMs: waitMs }, work);

/** Takes a place for a search by words. A `patient` search waits for one. */
export async function startWords(patient: boolean): Promise<boolean> {
  if (running < mostAtOnce) {
    running += 1;
    return true;
  }
  const wait = sharedWait.getStore() ?? { leftMs: waitMs };
  if (!patient || wait.leftMs <= 0 || waiting.size >= mostWaiting) return false;
  const startedAt = performance.now();
  const started = await new Promise<boolean>((resolve) => {
    const start = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      waiting.delete(start);
      resolve(false);
    }, wait.leftMs);
    waiting.add(start);
  });
  wait.leftMs = started ? wait.leftMs - (performance.now() - startedAt) : 0;
  return started;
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
