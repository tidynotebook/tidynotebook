import { listWorkspaces } from '@tidynotebook/api-client';
import type { EarlyList } from '../lib/early-list.ts';

export type EarlyWorkspaces = EarlyList<ReturnType<typeof readWorkspaceList>>;

export async function readWorkspaceList() {
  const first = await listWorkspaces({ query: { limit: 500 } });
  return first.data?.nextCursor || first.response?.status === 400
    ? await import('../lib/workspace-pages.ts').then(
        ({ readAllWorkspaces }) => readAllWorkspaces(first),
        () => ({ data: undefined, error: undefined, response: undefined }),
      )
    : first;
}
