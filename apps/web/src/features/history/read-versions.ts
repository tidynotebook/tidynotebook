import {
  getFile,
  getRevision,
  listHistory,
  type HistoryRevisionItem,
} from '@tidynotebook/api-client';
import type { DiffHunk } from '@tidynotebook/editor';
import { problemMessage } from '../../app/problem-message.ts';
import { requestDiff } from './diff-worker.ts';

/** How many history entries one page requests. */
const historyPageSize = 50;

/** The loaded file head behind the history. */
export type FileHead =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'purged' }
  | { readonly status: 'unknown' }
  | {
      readonly status: 'ready';
      readonly path: string;
      readonly kind: 'note' | 'attachment';
      readonly headRevisionId: string | null;
      /** `null` when the server did not send the text. */
      readonly headText: string | null;
    };

/** Reads the head of the file as the server holds it now. */
export async function readHead(
  workspaceId: string,
  fileId: string,
): Promise<FileHead> {
  // History shows the text of the head and no document.
  const result = await getFile({
    path: { workspaceId, fileId },
    query: { content: 'text' },
  });
  if (result.error !== undefined || result.data === undefined) {
    const code = result.response?.status ?? 0;
    if (code === 410) return { status: 'purged' };
    if (code === 404) return { status: 'unknown' };
    return { status: 'error', message: problemMessage(result.error) };
  }
  const file = result.data;
  return {
    status: 'ready',
    path: file.path,
    kind: file.kind,
    headRevisionId: file.headRevisionId,
    headText: file.head === null ? '' : file.head.text,
  };
}

/** One page of the versions: the newest ones, or the ones after a cursor. */
export const historyPage = (
  workspaceId: string,
  fileId: string,
  cursor?: string,
) =>
  listHistory({
    path: { workspaceId, fileId },
    query: { limit: historyPageSize, ...(cursor ? { cursor } : {}) },
  });

/** Why a read did not give its answer. */
type Unread = { readonly problem: string };

/** The versions that came after the newest one of the list. */
async function newerVersions(
  workspaceId: string,
  fileId: string,
  items: readonly HistoryRevisionItem[],
): Promise<readonly HistoryRevisionItem[] | Unread> {
  const known = new Set(items.map((item) => item.revisionId));
  const newer: HistoryRevisionItem[] = [];
  let cursor: string | undefined;
  do {
    const { data, error } = await historyPage(workspaceId, fileId, cursor);
    if (error !== undefined || data === undefined)
      return { problem: problemMessage(error) };
    const at = data.revisions.findIndex((item) => known.has(item.revisionId));
    if (at !== -1) return [...newer, ...data.revisions.slice(0, at)];
    newer.push(...data.revisions);
    cursor = data.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return newer;
}

/** The text of a version. The list leaves out a long one. */
export async function versionText(
  workspaceId: string,
  item: HistoryRevisionItem,
): Promise<string | Unread> {
  if (item.text !== null || item.deleted || item.objectId !== null)
    return item.text ?? '';
  const { data, error } = await getRevision({
    path: { workspaceId, revisionId: item.revisionId },
  });
  return error !== undefined || data === undefined
    ? { problem: problemMessage(error) }
    : (data.text ?? '');
}

/** The state of the inline comparison. */
export type DiffState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly hunks: readonly DiffHunk[] }
  | { readonly status: 'limit' }
  | { readonly status: 'error'; readonly message: string };

/** Compares a version with the current text. */
export async function compareVersion(
  text: string,
  headText: string,
): Promise<DiffState> {
  try {
    const compared = await requestDiff(text, headText);
    return compared.kind === 'complete'
      ? { status: 'ready', hunks: compared.hunks }
      : { status: 'limit' };
  } catch {
    return { status: 'error', message: 'The comparison did not finish.' };
  }
}

/** The state of the selected revision detail. */
export type RevisionDetail =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'ready';
      readonly item: HistoryRevisionItem;
      readonly text: string;
    };

/**
 * What came after the list was read: the head, the versions that the list does
 * not have, and the open version compared with the text of that head. One part
 * that does not load fails all, so no part shows without the others.
 */
export async function readNewer(
  workspaceId: string,
  fileId: string,
  items: readonly HistoryRevisionItem[],
  open: HistoryRevisionItem | undefined,
): Promise<
  | Unread
  | {
      readonly head: FileHead;
      readonly newer: readonly HistoryRevisionItem[];
      readonly compared: {
        readonly detail: RevisionDetail;
        readonly diff: DiffState;
      } | null;
    }
> {
  const head = await readHead(workspaceId, fileId);
  if (head.status === 'error') return { problem: head.message };
  if (head.status === 'purged')
    return { problem: 'The note was deleted permanently.' };
  if (head.status !== 'ready')
    return {
      problem: 'The note is not in this workspace now. It can be in Trash.',
    };
  const isNote = head.kind === 'note';
  if (isNote && head.headText === null)
    return { problem: 'The text of the newest version did not load.' };
  const newer = await newerVersions(workspaceId, fileId, items);
  if ('problem' in newer) return newer;
  if (open === undefined || !isNote) return { head, newer, compared: null };
  const text = await versionText(workspaceId, open);
  if (typeof text !== 'string') return text;
  return {
    head,
    newer,
    compared: {
      detail: { status: 'ready', item: open, text },
      diff: await compareVersion(text, head.headText ?? ''),
    },
  };
}
