import { useContext, useLayoutEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FrameSideTarget } from './frame-side-context.ts';

/**
 * Puts content into the side panel of the frame.
 *
 * The claim is a layout effect, so the panel opens in the same paint as the
 * page. A loading state renders this too, and the page then keeps its place
 * when its content arrives.
 */
export function FrameSide({ children }: { readonly children: ReactNode }) {
  const { element: target, claim } = useContext(FrameSideTarget);
  useLayoutEffect(() => claim?.(), [claim]);
  return target ? createPortal(children, target) : null;
}
