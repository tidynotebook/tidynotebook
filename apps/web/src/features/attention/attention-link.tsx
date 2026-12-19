/**
 * The count of parked saves and the link that reaches them.
 *
 * The link lives in its own module so the shell and the save state chip can
 * show the count without loading the whole Needs attention screen.
 */
import { type ReactNode } from 'react';
import { Link } from 'react-router';
import { rowClassName } from '@tidynotebook/ui';

import { attentionTitle } from '../../lib/save-status-words.ts';

/** A link to the screen, shown only while a save waits there. */
export function AttentionLink({
  workspaceId,
  count,
  className,
}: {
  readonly workspaceId: string;
  readonly count: number;
  readonly className?: string | undefined;
}): ReactNode {
  if (count <= 0) return null;
  return (
    <Link
      className={className ?? rowClassName({ danger: true, inset: false })}
      to={`/w/${workspaceId}/attention`}
    >
      {attentionTitle} ({count})
    </Link>
  );
}
