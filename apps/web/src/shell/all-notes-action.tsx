import { buttonClassName } from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** Every page without content gives a route back to the note list. */
export function AllNotesAction({
  workspaceId,
}: {
  readonly workspaceId: string | undefined;
}): ReactNode {
  return (
    <Link
      className={buttonClassName({ variant: 'secondary' })}
      to={workspaceId === undefined ? '/' : `/w/${workspaceId}`}
    >
      Go to All notes
    </Link>
  );
}
