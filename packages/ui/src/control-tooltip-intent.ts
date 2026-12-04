import type { FocusEvent, PointerEvent } from 'react';
import { hasVisibleFocus } from './focus-input.ts';

export function showControlTooltip(
  event: FocusEvent<HTMLElement> | PointerEvent<HTMLElement>,
  text = event.currentTarget.title,
): void {
  const anchor = event.currentTarget;
  const pointer = 'pointerType' in event ? event.nativeEvent : null;
  if (
    text &&
    window.matchMedia('(any-hover: hover) and (any-pointer: fine)').matches &&
    (pointer === null
      ? hasVisibleFocus(anchor)
      : pointer.pointerType !== 'touch')
  )
    void import('./tooltip.ts').then(
      ({ showTooltip }) => showTooltip(anchor, text, pointer),
      () => {},
    );
}
