import { LoadingState } from '@tidynotebook/ui';
import { lazy, Suspense, type ReactNode } from 'react';
import type { AdministrationPage } from './administration.tsx';
import { AdministrationInset } from './administration-inset.tsx';

const AdministrationSettings = lazy(async () => ({
  default: (await import('./administration.tsx')).AdministrationSettings,
}));

/** One page of the administration, which loads its code when it opens. */
export function AdministrationSection({
  page,
  label,
}: {
  readonly page: AdministrationPage;
  readonly label: string;
}): ReactNode {
  return (
    <Suspense
      fallback={
        <AdministrationInset page={page}>
          <LoadingState label={label} />
        </AdministrationInset>
      }
    >
      <AdministrationSettings page={page} />
    </Suspense>
  );
}
