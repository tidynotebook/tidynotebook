/** The place where a search of the whole account continues. */
import { Buffer } from 'node:buffer';
import { maxPageSize } from '@tidynotebook/core';
import {
  decodeWorkspaceCursor,
  encodeWorkspaceCursor,
} from '../workspace-cursor.ts';
import type { ContractCall } from './registry.ts';
import {
  nullableText,
  readContract,
  record,
  rows,
  searchMatchLimit,
  text,
  ToolFailure,
} from './read-support.ts';

export async function workspacePage(
  call: ContractCall,
  limit: number,
  cursor: string | null,
) {
  const answer = await readContract(call, 'listWorkspaces', {
    query: { limit, ...(cursor === null ? {} : { cursor }) },
  });
  return {
    workspaces: rows(answer, 'workspaces'),
    nextCursor: nullableText(answer, 'nextCursor'),
  };
}

export function workspaceBoundary(workspace: Record<string, unknown>) {
  return {
    workspaceId: text(workspace, 'workspaceId'),
    name: text(workspace, 'name'),
    personal: workspace.personal === true,
  };
}

async function workspaceCursorAtOffset(call: ContractCall, offset: number) {
  let cursor: string | null = null;
  let remaining = offset;
  while (remaining > 0) {
    const limit = Math.min(remaining, maxPageSize);
    const page = await workspacePage(call, limit, cursor);
    const last = page.workspaces.at(-1);
    if (last === undefined || page.workspaces.length < limit)
      throw new ToolFailure(
        'This search position is past the workspace list. Start the search again.',
      );
    remaining -= page.workspaces.length;
    cursor = page.nextCursor ?? encodeWorkspaceCursor(workspaceBoundary(last));
  }
  return cursor;
}

/** How the server found the matches: `mixed` when a page has both kinds. */
export const searchKinds = ['words', 'index', 'mixed'] as const;
export type PageKind = (typeof searchKinds)[number];

export const readKind = (value: unknown): PageKind | null =>
  searchKinds.find((kind) => kind === value) ?? null;

type SearchPosition = {
  readonly after: string | null;
  readonly hitOffset: number;
  readonly activeWorkspace: string | null;
  /** The kind of the matches that the last page gave of this workspace. */
  readonly kind: PageKind | null;
};

type LegacySearchPosition = {
  readonly workspace: number;
  readonly offset: number;
};

const isCount = (value: unknown, max: number): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= max;

function keysOf(position: Record<string, unknown>): string {
  return Object.keys(position).sort().join(',');
}

function legacyPosition(
  position: Record<string, unknown>,
): LegacySearchPosition | null {
  const { workspace, offset } = position;
  return keysOf(position) === 'offset,query,workspace' &&
    isCount(workspace, 1000) &&
    isCount(offset, searchMatchLimit)
    ? { workspace, offset }
    : null;
}

function currentPosition(
  position: Record<string, unknown>,
): SearchPosition | null {
  const { version, after, hitOffset, activeWorkspace, ...rest } = position;
  const kind = readKind(rest.kind);
  if (
    keysOf(position) !==
      `activeWorkspace,after,hitOffset,${kind === null ? '' : 'kind,'}query,version` ||
    version !== 1 ||
    typeof after !== 'string' ||
    !isCount(hitOffset, searchMatchLimit - 1)
  )
    return null;
  const boundary = decodeWorkspaceCursor(after);
  if (boundary === null) return null;
  if (activeWorkspace === null)
    return hitOffset === 0 && kind === null
      ? { after, hitOffset, activeWorkspace, kind }
      : null;
  return activeWorkspace === boundary.workspaceId
    ? { after, hitOffset, activeWorkspace: boundary.workspaceId, kind }
    : null;
}

function readSearchPosition(
  input: Record<string, unknown>,
  query: string,
): SearchPosition | LegacySearchPosition {
  if (input.cursor === undefined)
    return { after: null, hitOffset: 0, activeWorkspace: null, kind: null };
  try {
    const position = record(
      JSON.parse(
        Buffer.from(text(input, 'cursor'), 'base64url').toString('utf8'),
      ),
    );
    const read =
      position.query === query
        ? (legacyPosition(position) ?? currentPosition(position))
        : null;
    if (read !== null) return read;
  } catch {
    // The message below is the same for each cursor that cannot be read.
  }
  throw new ToolFailure(
    'This search cursor is not valid. Start the search again.',
  );
}

export async function searchPosition(
  input: Record<string, unknown>,
  query: string,
  call: ContractCall,
): Promise<SearchPosition> {
  const position = readSearchPosition(input, query);
  if (!('workspace' in position)) return position;
  const after = await workspaceCursorAtOffset(call, position.workspace);
  const [workspace] = (await workspacePage(call, 1, after)).workspaces;
  if (workspace === undefined)
    return { after, hitOffset: 0, activeWorkspace: null, kind: null };
  const boundary = workspaceBoundary(workspace);
  return {
    after: encodeWorkspaceCursor(boundary),
    activeWorkspace: boundary.workspaceId,
    hitOffset: position.offset,
    kind: null,
  };
}

/** The cursor after a workspace, or after some matches of it. */
export function searchCursor(
  query: string,
  after: string,
  inside: {
    readonly workspaceId: string;
    readonly hitOffset: number;
    readonly kind: PageKind | null;
  } | null = null,
) {
  return Buffer.from(
    JSON.stringify({
      version: 1,
      query,
      after,
      activeWorkspace: inside?.workspaceId ?? null,
      hitOffset: inside?.hitOffset ?? 0,
      kind: inside?.kind ?? undefined,
    }),
  ).toString('base64url');
}
