import { DialogBody } from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import type { AdministrationPage } from './administration.tsx';

/** The mail page is a form with its own inset, so its other states need one. */
export function AdministrationInset({
  page,
  children,
}: {
  readonly page: AdministrationPage;
  readonly children: ReactNode;
}): ReactNode {
  return page === 'mail' ? <DialogBody>{children}</DialogBody> : children;
}
