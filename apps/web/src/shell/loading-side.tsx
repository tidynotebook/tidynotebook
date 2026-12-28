import type { ReactNode } from 'react';
import { FrameSide, Inset, LoadingState } from '@tidynotebook/ui';

/** The bars of a side panel that loads. The page beside it says what loads. */
export function LoadingSideContent(): ReactNode {
  return (
    <Inset as="div" pad={4}>
      <LoadingState shape="list" rows={3} />
    </Inset>
  );
}

/**
 * The side panel of a page that loads. It holds the place of the panel, so
 * the page does not move when its content arrives.
 */
export function LoadingSide(): ReactNode {
  return (
    <FrameSide>
      <LoadingSideContent />
    </FrameSide>
  );
}
