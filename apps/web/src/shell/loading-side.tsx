import type { ReactNode } from 'react';
import { FrameSide, Inset, LoadingState } from '@tidynotebook/ui';

/**
 * The side panel of a page that loads. It holds the place of the panel, so
 * the page does not move when its content arrives.
 */
export function LoadingSide({ label }: { readonly label: string }): ReactNode {
  return (
    <FrameSide>
      <Inset as="div" pad={4}>
        <LoadingState shape="list" rows={3} label={label} />
      </Inset>
    </FrameSide>
  );
}
