import { LoadingState } from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import type { AdministrationPage } from './administration.tsx';
import { AdministrationInset } from './administration-inset.tsx';
import { LoadProblem } from './load-problem.tsx';

/** A page of the administration that has no answer yet, or a failed one. */
export function AdministrationState({
  page,
  message,
  onRetry,
}: {
  readonly page: AdministrationPage;
  /** Why the read failed, or an empty text while it runs. */
  readonly message: string;
  readonly onRetry: () => void;
}): ReactNode {
  return (
    <AdministrationInset page={page}>
      {message === '' ? (
        <LoadingState
          shape="list"
          rows={3}
          label="Loading administration settings"
        />
      ) : (
        <LoadProblem message={message} waits={false} onRetry={onRetry} />
      )}
    </AdministrationInset>
  );
}
