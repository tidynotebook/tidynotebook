import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { focusOutline, Inline, LoadingState, Stack } from '@tidynotebook/ui';
import { getRevision } from '@tidynotebook/api-client';
import type { DiffResult } from '@tidynotebook/editor';
import type { AppRun } from '../../lib/app-changes.ts';
import { requestDiff } from '../history/diff-worker.ts';
import { InlineDiff } from '../history/inline-diff.tsx';

type Comparison = DiffResult | { readonly kind: 'loading' | 'failed' };

async function textOf(
  workspaceId: string,
  revisionId: string,
): Promise<string> {
  const { data } = await getRevision({ path: { workspaceId, revisionId } });
  if (data === undefined) throw new Error('The version could not be read.');
  return data.text ?? '';
}

async function compare(
  workspaceId: string,
  beforeId: string | null,
  afterId: string,
): Promise<DiffResult> {
  const [before, after] = await Promise.all([
    beforeId === null ? '' : textOf(workspaceId, beforeId),
    textOf(workspaceId, afterId),
  ]);
  // The time limit includes the first load of the worker, which a slow
  // connection can miss. The second try has the worker from the cache.
  const first = await requestDiff(before, after);
  return first.kind === 'limit' ? requestDiff(before, after) : first;
}

/** The lines that an app changed in one note, and the ways to the note. */
export function RunChanges({ run }: { readonly run: AppRun }): ReactNode {
  const { workspaceId, fileId, kind, deleted, revisionId, file } = run.newest;
  const beforeId = run.oldest.before?.revisionId ?? null;
  const text = kind === 'note' && !deleted;
  const [comparison, setComparison] = useState<Comparison>({ kind: 'loading' });
  useEffect(() => {
    if (!text) return;
    let cancelled = false;
    void compare(workspaceId, beforeId, revisionId)
      .catch(() => ({ kind: 'failed' as const }))
      .then((result) => {
        if (!cancelled) setComparison(result);
      });
    return () => {
      cancelled = true;
    };
  }, [text, workspaceId, beforeId, revisionId]);
  const note = `/w/${workspaceId}/notes/${fileId}`;
  const link = `text-secondary text-accent underline ${focusOutline}`;
  return (
    <Stack gap={3}>
      <Inline gap={4} wrap>
        {file.deleted ? (
          <Link className={link} to={`/w/${workspaceId}/trash`}>
            Open Trash
          </Link>
        ) : (
          <Link className={link} to={note}>
            Open note
          </Link>
        )}
        <Link className={link} to={`${note}/history`}>
          Version history
        </Link>
      </Inline>
      {!text ? null : comparison.kind === 'loading' ? (
        <LoadingState shape="list" rows={3} label="Loading changes" />
      ) : comparison.kind === 'complete' ? (
        <InlineDiff
          hunks={comparison.hunks}
          idPrefix={`app-${revisionId}`}
          oldLabel="Before"
          newLabel="After"
          sameText="The text of the note did not change."
        />
      ) : (
        <p className="m-0 text-secondary text-muted">
          {comparison.kind === 'failed'
            ? 'The versions could not be read. Close this row and open it again.'
            : 'The change is too large to show line by line. Open the version history to read it.'}
        </p>
      )}
    </Stack>
  );
}
