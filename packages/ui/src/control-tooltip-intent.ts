import type { FocusEvent, PointerEvent } from 'react';

export function showControlTooltip(
  event: FocusEvent<HTMLElement> | PointerEvent<HTMLElement>,
  text = event.currentTarget.title,
): void {
  const anchor = event.currentTarget;
  const pointer = 'pointerType' in event ? event.nativeEvent : null;
  if (
    text &&
    (pointer === null
      ? anchor.matches(':focus-visible')
      : pointer.pointerType !== 'touch')
  )
    void import('./tooltip.ts').then(
      ({ showTooltip }) => showTooltip(anchor, text, pointer),
      () => {},
    );
}
