import type { Workspace } from '@tidynotebook/api-client';
export * from '@tidynotebook/api-client';
type ListResult = {
  readonly data?: {
    readonly workspaces: readonly Workspace[];
    readonly nextCursor?: string | null;
  };
  readonly error?: unknown;
  readonly response?: { readonly status: number };
};
export const requests: ReturnType<typeof Promise.withResolvers<ListResult>>[] =
  [];
export const requestedQueries: (
  Readonly<{ limit?: number; cursor?: string }> | undefined
)[] = [];
export const exportRequests: string[] = [];
export function inspectWorkspaceExport({
  path,
}: {
  path: { workspaceId: string };
}) {
  exportRequests.push(path.workspaceId);
  return Promise.resolve({ response: { status: 200, headers: new Headers() } });
}
export function exportWorkspaceAddress({
  workspaceId,
}: {
  workspaceId: string;
}) {
  return `http://localhost/export/${workspaceId}`;
}
export function listWorkspaces(options?: {
  query?: { limit?: number; cursor?: string };
}): Promise<ListResult> {
  requestedQueries.push(options?.query);
  const request = Promise.withResolvers<ListResult>();
  requests.push(request);
  return request.promise;
}
