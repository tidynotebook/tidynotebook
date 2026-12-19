import { createContext, useContext } from 'react';

/** What the frame publishes and a route reads. */
type HeaderSlotValue = {
  /** The element of the header that holds the actions of the route. */
  readonly host: HTMLElement | null;
  /** The frame calls this with the element it rendered, and with null. */
  readonly setHost: (element: HTMLElement | null) => void;
  /** The element of the breadcrumb that holds the last part of the route. */
  readonly leafHost: HTMLElement | null;
  /** The frame calls this with the element it rendered, and with null. */
  readonly setLeafHost: (element: HTMLElement | null) => void;
  /** True while a route names the last part of the breadcrumb itself. */
  readonly leafFilled: boolean;
  /** Claims the last part. Call what it returns to give the part back. */
  readonly claimLeaf: () => () => void;
};

export const HeaderSlotContext = createContext<HeaderSlotValue | null>(null);

/** The value a component outside a frame reads: two slots that go nowhere. */
const noSlots: HeaderSlotValue = {
  host: null,
  setHost: (): void => undefined,
  leafHost: null,
  setLeafHost: (): void => undefined,
  leafFilled: false,
  claimLeaf: () => (): void => undefined,
};

/**
 * Reads the header slots.
 *
 * A component outside a `HeaderSlotProvider` receives slots with no host, so
 * a screen rendered on its own, such as an error page, renders its actions
 * nowhere instead of failing.
 */
export function useHeaderSlot(): HeaderSlotValue {
  return useContext(HeaderSlotContext) ?? noSlots;
}
