import { buttonClassName } from '@tidynotebook/ui';
import { Link } from 'react-router';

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
