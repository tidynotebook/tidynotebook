import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const FrameSideTarget = createContext<{
  readonly element: HTMLElement | null;
  readonly overlay: boolean;
  readonly drawer?: boolean;
  /** Whether the side panel shows now. */
  readonly visible?: boolean;
  /**
   * Shows the side panel and moves the focus into it: to the element with
   * the `field` id when one is named, else to its first control. A sheet
   * ignores `field` and always opens at its top, so it has one view.
   */
  readonly open?: (opener: HTMLElement, field?: string) => void;
  /** Closes the sheet. The caller moves the focus. */
  readonly closeSheet?: () => void;
}>({ element: null, overlay: false });

export function FrameSide({ children }: { readonly children: ReactNode }) {
  const { element: target } = useContext(FrameSideTarget);
  return target ? createPortal(children, target) : null;
}

export const frameSidebarClass = 'w-frame-sidebar';
export const frameSideClass =
  'fixed top-frame-header bottom-0 right-0 z-20 w-frame-side flex-col border-l border-edge-line bg-surface';
/** The side panel as a sheet over the lower half of a short screen. */
export const frameSideSheetClass =
  'fixed inset-x-0 bottom-0 z-40 h-1/2 flex-col overflow-hidden rounded-t-xl border-t border-edge-subtle bg-card shadow-modal';
