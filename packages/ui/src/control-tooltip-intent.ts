import type { SyntheticEvent } from 'react';

export function showControlTooltip(
  event: SyntheticEvent<HTMLElement>,
  text = event.currentTarget.title,
): void {
  const anchor = event.currentTarget;
  const keyboard = event.type === 'focus';
  if (
    text &&
    (keyboard
      ? anchor.matches(':focus-visible')
      : 'pointerType' in event && event.pointerType !== 'touch')
  )
    void import('./tooltip.ts').then(
      ({ showTooltip }) => showTooltip(anchor, text, keyboard),
      () => {},
    );
}
