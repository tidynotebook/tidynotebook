import { focusOutline } from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { displayNoteName } from '../../lib/note-name.ts';
import { folderOf, relativeTime } from '../../lib/relative-time.ts';
import type { TrashItem } from '../../lib/trash-view.ts';

/**
 * The name and the details of one deleted note. A note with text that this
 * device did not send links to the page that shows the text.
 */
export function TrashRowText({
  item,
  workspaceId,
  now,
  hasUnsentText,
}: {
  readonly item: TrashItem;
  readonly workspaceId: string;
  readonly now: number;
  readonly hasUnsentText: boolean;
}): ReactNode {
  const name = displayNoteName(item.path);
  const folder = folderOf(item.path);
  const title = folder === null ? name : name.slice(folder.length + 1);
  const when = item.deletedAt === null ? '' : relativeTime(item.deletedAt, now);
  const parts = [folder ?? 'All notes'];
  if (when !== '') parts.push(`deleted ${when}`);
  if (item.pending) parts.push('waiting to go up');
  if (hasUnsentText) parts.push('has text that was not sent');
  return (
    <div className="min-w-0 flex-1">
      <p className="m-0 line-clamp-2 break-words text-body text-strong lg:line-clamp-1">
        {hasUnsentText ? (
          <Link
            className={`rounded-sm text-accent underline ${focusOutline}`}
            to={`/w/${workspaceId}/notes/${item.fileId}`}
          >
            {title}
          </Link>
        ) : (
          title
        )}
      </p>
      <p className="m-0 break-words text-secondary text-muted">
        {parts.join(' \u00b7 ')}
      </p>
    </div>
  );
}
