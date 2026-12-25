/** The matches of `search_notes`, from one workspace or from the account. */
import { encodeWorkspaceCursor } from '../workspace-cursor.ts';
import type { ContractCall } from './registry.ts';
import {
  readKind,
  searchCursor,
  searchPosition,
  workspaceBoundary,
  workspacePage,
  type PageKind,
} from './search-position.ts';
import {
  fits,
  noteIdentity,
  readContractAnswer,
  rows,
  searchMatchLimit,
  searchWorkspaceLimit,
  text,
  tooLarge,
  ToolFailure,
} from './read-support.ts';

export async function searchHits(
  call: ContractCall,
  workspaceId: string,
  query: string,
  skipUnavailable = false,
) {
  const answer = await call('searchFiles', {
    params: { workspaceId },
    query: { query, limit: searchMatchLimit },
  });
  if (skipUnavailable && [403, 404, 410].includes(answer.status))
    return { matches: [], moreMatches: false, searchKind: null };
  const body = readContractAnswer(answer);
  const matches = rows(body, 'hits').map((entry) => ({
    ...noteIdentity(workspaceId, entry),
    version: text(entry, 'revisionId'),
    excerpt: rows(entry, 'excerpt').map(({ text, marked }) => ({
      text,
      marked,
    })),
  }));
  return {
    matches,
    moreMatches: body.moreMatches === true,
    searchKind: readKind(body.searchKind),
  };
}

type Visit = {
  readonly workspaceId: string;
  readonly after: string;
  readonly hitOffset: number;
  readonly kind: PageKind | null;
};

/** The workspaces that one page searches, in their order. */
async function searchVisits(
  input: Record<string, unknown>,
  query: string,
  call: ContractCall,
) {
  const { activeWorkspace, after, hitOffset, kind } = await searchPosition(
    input,
    query,
    call,
  );
  const page = await workspacePage(
    call,
    searchWorkspaceLimit - (activeWorkspace === null ? 0 : 1),
    after,
  );
  const visits: Visit[] = page.workspaces
    .map((workspace) => {
      const boundary = workspaceBoundary(workspace);
      return {
        workspaceId: boundary.workspaceId,
        after: encodeWorkspaceCursor(boundary),
        hitOffset: 0,
        kind: null,
      };
    })
    .filter(({ workspaceId }) => workspaceId !== activeWorkspace);
  if (activeWorkspace !== null && after !== null)
    visits.unshift({ workspaceId: activeWorkspace, after, hitOffset, kind });
  return { visits, nextCursor: page.nextCursor };
}

/**
 * The matches of a workspace that a page has not given yet.
 *
 * The two kinds of search have different orders, so a position in one has no
 * meaning in the other. The matches then start again, one time only: a search
 * that changes its kind on each page must also come to its end.
 */
async function visitWorkspace(call: ContractCall, visit: Visit, query: string) {
  const { matches, moreMatches, searchKind } = await searchHits(
    call,
    visit.workspaceId,
    query,
    true,
  );
  const changed =
    visit.kind !== null && searchKind !== null && visit.kind !== searchKind;
  const startsAgain = changed && visit.kind !== 'mixed';
  return {
    matches,
    start: startsAgain ? 0 : visit.hitOffset,
    moreMatches: moreMatches || visit.kind === 'mixed',
    kind: changed ? 'mixed' : searchKind,
  } as const;
}

/** Searches the workspaces of the account in turn, from the cursor on. */
export async function searchAccount(
  input: Record<string, unknown>,
  query: string,
  limit: number,
  call: ContractCall,
) {
  if (input.offset !== undefined)
    throw new ToolFailure(
      'This search needs its cursor. Use the cursor from the last page.',
    );
  const { visits, nextCursor: nextVisits } = await searchVisits(
    input,
    query,
    call,
  );
  const hits: Record<string, unknown>[] = [];
  let lastCursor: string | null = null;
  let moreMatches = false;
  let searchKind: PageKind | null = null;
  const pageOf = (items: typeof hits, nextCursor: string | null) => ({
    hits: items,
    nextOffset: null,
    nextCursor,
    moreMatches,
    searchKind,
  });
  for (const [index, visit] of visits.entries()) {
    const found = await visitWorkspace(call, visit, query);
    moreMatches ||= found.moreMatches;
    if (found.kind !== null)
      searchKind =
        searchKind === null || searchKind === found.kind ? found.kind : 'mixed';
    const { matches } = found;
    for (let offset = found.start; offset < matches.length; offset += 1) {
      const item = matches[offset];
      if (item === undefined) throw new Error('The search match is missing.');
      const moreInWorkspace = offset + 1 < matches.length;
      const moreWorkspaces = index + 1 < visits.length || nextVisits !== null;
      const nextCursor = moreInWorkspace
        ? searchCursor(query, visit.after, {
            workspaceId: visit.workspaceId,
            hitOffset: offset + 1,
            kind: found.kind,
          })
        : moreWorkspaces
          ? searchCursor(query, visit.after)
          : null;
      if (!fits(pageOf([...hits, item], nextCursor))) {
        if (hits.length === 0) tooLarge();
        return pageOf(hits, lastCursor);
      }
      hits.push(item);
      lastCursor = nextCursor;
      if (hits.length === limit) return pageOf(hits, nextCursor);
    }
  }
  const body = pageOf(
    hits,
    nextVisits === null ? null : searchCursor(query, nextVisits),
  );
  return fits(body) ? body : pageOf(hits, lastCursor);
}
