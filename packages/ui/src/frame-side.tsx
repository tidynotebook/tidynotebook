import { useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FrameSideTarget } from './frame-side-context.ts';

export function FrameSide({ children }: { readonly children: ReactNode }) {
  const { element: target } = useContext(FrameSideTarget);
  return target ? createPortal(children, target) : null;
}
