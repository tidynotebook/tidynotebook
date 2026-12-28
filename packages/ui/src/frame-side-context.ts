import { createContext } from 'react';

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
  /**
   * Tells the frame that the page fills the panel. Call what it returns to
   * give the panel back.
   */
  readonly claim?: () => () => void;
  /** Closes the sheet. The caller moves the focus. */
  readonly closeSheet?: () => void;
}>({ element: null, overlay: false });
