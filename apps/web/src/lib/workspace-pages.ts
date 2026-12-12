import { listWorkspaces, type Workspace } from '@tidynotebook/api-client';

/** Read the complete list before callers make membership decisions. */
export async function readAllWorkspaces(
  first?: Awaited<ReturnType<typeof listWorkspaces<false>>>,
) {
  const workspaces = new Map<string, Workspace>();
  let page = first ?? (await listWorkspaces({ query: { limit: 500 } }));
  let usedBareGet = false;
  for (;;) {
    // An older replica can refuse the new query fields during a rolling upgrade.
    if (
      !usedBareGet &&
      page.response?.status === 400 &&
      page.error?.code === 'invalid_request'
    ) {
      usedBareGet = true;
      workspaces.clear();
      page = await listWorkspaces();
    }
    if (!page.data) return page;
    for (const workspace of page.data.workspaces)
      workspaces.set(workspace.workspaceId, workspace);
    const cursor = page.data.nextCursor;
    if (typeof cursor !== 'string')
      return {
        ...page,
        data: { workspaces: [...workspaces.values()], nextCursor: null },
      };
    page = await listWorkspaces({ query: { limit: 500, cursor } });
  }
}
