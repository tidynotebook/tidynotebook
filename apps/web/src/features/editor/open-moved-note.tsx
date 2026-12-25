import { buttonClassName } from '@tidynotebook/ui';
import { Link } from 'react-router';

/** A message with a note to open stays longer than one without. */
export const movedNoticeMs = 8000;

export function OpenNote({ path }: { readonly path: string }) {
  return (
    <Link
      to={path}
      className={buttonClassName({ variant: 'secondary', size: 'compact' })}
    >
      Open
    </Link>
  );
}
