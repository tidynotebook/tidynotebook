import type { ReactNode } from 'react';
import { LoadingState, PageRegion } from '@tidynotebook/ui';
import { LoadingSide } from '../../shell/loading-side.tsx';

/** A note that loads, with the side panel that it will fill. */
export function NoteLoading({ label }: { readonly label: string }): ReactNode {
  return (
    <>
      <PageRegion>
        <LoadingState shape="note" label={label} />
      </PageRegion>
      <LoadingSide label="Loading note details" />
    </>
  );
}
