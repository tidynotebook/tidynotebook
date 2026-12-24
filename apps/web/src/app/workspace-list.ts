import { listWorkspaces } from '@tidynotebook/api-client';
import type { EarlyList } from '../lib/early-list.ts';

/** One request of the list, and when it started. */
export type WorkspaceRead = {
  readonly result: ReturnType<typeof readWorkspaceList>;
  readonly askedAt: number;
};

export type EarlyWorkspaces = EarlyList<WorkspaceRead>;

/** Asks the server for the list now. */
export function askWorkspaceList(): WorkspaceRead {
  return { result: readWorkspaceList(), askedAt: performance.now() };
}

async function readWorkspaceList() {
  const first = await listWorkspaces({ query: { limit: 500 } });
  return first.data?.nextCursor || first.response?.status === 400
    ? await import('../lib/workspace-pages.ts').then(
        ({ readAllWorkspaces }) => readAllWorkspaces(first),
        () => ({ data: undefined, error: undefined, response: undefined }),
      )
    : first;
}
