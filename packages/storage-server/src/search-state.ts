/** What this process remembers of its last searches. It holds no answer. */

/**
 * How long a workspace uses the text index alone after a search that took too
 * long. A database with too much work must not do each search two times.
 */
const restMs = 10_000;

/** How long the pages of one search come from the same kind of search. */
const sameAnswerMs = 60_000;

const mostAnswers = 1_000;

/**
 * How many searches by words run at the same time. Each one needs much of the
 * processor of the database, so more of them would make the saves slow.
 */
const mostAtOnce = 4;
let running = 0;

/** Takes a place for a search by words. A `next` page always gets one. */
export function startWords(next: boolean): boolean {
  if (!next && running >= mostAtOnce) return false;
  running += 1;
  return true;
}

export function endWords(): void {
  running -= 1;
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

/** The two kinds of search: by the words of the notes, or the text index. */
export type SearchKind = 'words' | 'text';

const answers = new Map<string, { kind: SearchKind; end: number }>();

const keyOf = (workspaceId: string, query: string, limit: number): string =>
  `${workspaceId} ${String(limit)} ${query}`;

/** The kind of search that answered this query a moment ago. */
export function lastKind(
  workspaceId: string,
  query: string,
  limit: number,
): SearchKind | null {
  const answer = answers.get(keyOf(workspaceId, query, limit));
  return answer !== undefined && performance.now() < answer.end
    ? answer.kind
    : null;
}

export function rememberKind(
  workspaceId: string,
  query: string,
  limit: number,
  kind: SearchKind,
): void {
  if (lastKind(workspaceId, query, limit) === kind) return;
  if (answers.size >= mostAnswers) answers.clear();
  answers.set(keyOf(workspaceId, query, limit), {
    kind,
    end: performance.now() + sameAnswerMs,
  });
}
