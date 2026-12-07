import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const FrameSideTarget = createContext<{
  readonly element: HTMLElement | null;
  readonly overlay: boolean;
  readonly drawer?: boolean;
  readonly open?: (opener: HTMLElement) => void;
}>({ element: null, overlay: false });

export function FrameSide({ children }: { readonly children: ReactNode }) {
  const { element: target } = useContext(FrameSideTarget);
  return target ? createPortal(children, target) : null;
}

export const frameSidebarClass = 'w-frame-sidebar';
export const frameSideClass =
  'fixed top-frame-header bottom-0 right-0 z-20 w-frame-side flex-col border-l border-edge-subtle bg-surface';
