/** Permission checked reads of the accepted path-based link index. */
import { authorize, type Actor } from '../identity/actor.ts';
import { fail, ok, type Result } from './model.ts';
import type { WorkspaceStore } from './ports.ts';

export type Backlink = {
  readonly fileId: string;
  readonly path: string;
  readonly revisionId: string;
};

export const maxBacklinkPageSize = 100;

export type BacklinkBoundary = Pick<Backlink, 'path' | 'fileId'>;

/** Lists live notes that link to the current path of one live file. */
export function listBacklinks(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  fileId: string,
): Promise<Result<readonly Backlink[]>> {
  return readBacklinks(store, actor, workspaceId, fileId, maxBacklinkPageSize);
}

export async function listBacklinksPage(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  fileId: string,
  limit: number,
  after?: BacklinkBoundary,
): Promise<
  Result<{ backlinks: readonly Backlink[]; next: BacklinkBoundary | null }>
> {
  const size = Math.max(1, Math.min(Math.trunc(limit), maxBacklinkPageSize));
  const result = await readBacklinks(
    store,
    actor,
    workspaceId,
    fileId,
    size + 1,
    after,
  );
  if (!result.ok) return result;
  const backlinks = result.value.slice(0, size);
  const next = result.value.length > size ? (backlinks.at(-1) ?? null) : null;
  return ok({ backlinks, next });
}

function readBacklinks(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  fileId: string,
  limit: number,
  after?: BacklinkBoundary,
): Promise<Result<readonly Backlink[]>> {
  return store.transact<Result<readonly Backlink[]>>(
    actor,
    workspaceId,
    async (tx) => {
      const role = await tx.role(actor.accountId);
      if (role === null) return fail('forbidden');
      const permitted = authorize(actor, workspaceId, role, 'read');
      if (!permitted.ok) return permitted;
      const target = await tx.file(fileId);
      if (target === null || target.deleted || target.headRevisionId === null)
        return fail('not_found', [fileId]);
      return ok(await tx.backlinks(target.path, limit, after));
    },
    { readOnly: true },
  );
}
