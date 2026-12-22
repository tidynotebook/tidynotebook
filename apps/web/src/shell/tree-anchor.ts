import type { MenuAnchor } from '@tidynotebook/ui';

/** The place on the screen of one element, for a menu that opens beside it. */
export function anchorOf(element: Element): MenuAnchor {
  const { top, left, width, height } = element.getBoundingClientRect();
  return { top, left, width, height };
}
