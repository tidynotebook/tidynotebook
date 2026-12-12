import { listCompletions } from '@tidynotebook/api-client';

export async function* completionPages(
  workspaceId: string,
  cursor: string | null,
  signal: AbortSignal,
) {
  do {
    if (signal.aborted) return;
    const answer: Awaited<ReturnType<typeof listCompletions>> =
      await listCompletions({
        path: { workspaceId },
        query: { limit: 100, ...(cursor ? { cursor } : {}) },
        signal,
      });
    if (signal.aborted) return;
    if (!answer.data) throw new Error('Could not read completions');
    yield answer.data;
    cursor = answer.data.nextCursor;
  } while (cursor);
}
