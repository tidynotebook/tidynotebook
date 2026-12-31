import type { PointerEvent, RefObject } from 'react';

const share = (from: number, size: number): number =>
  size === 0 ? 0 : Math.min(1, Math.max(0, from / size));

/**
 * A press and a drag on an area, as the part of its width and of its height.
 *
 * The area takes the pointer, so a drag goes on outside of it. `data-own-drag`
 * tells a phone sheet to stay in its place, and `touch-none` stops the scroll.
 * `track` is the part that the value covers, when the area is larger than it.
 */
export function colourDrag(
  onMove: (x: number, y: number) => void,
  onStart: () => void,
  track?: RefObject<HTMLElement | null>,
) {
  const move = (event: PointerEvent<HTMLElement>): void => {
    const box = (track?.current ?? event.currentTarget).getBoundingClientRect();
    onMove(
      share(event.clientX - box.left, box.width),
      share(event.clientY - box.top, box.height),
    );
  };
  return {
    'data-own-drag': '',
    onPointerDown: (event: PointerEvent<HTMLElement>): void => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      // On a touch screen, a field that loses the focus closes the keyboard
      // and moves the area away from the finger.
      if (event.pointerType !== 'touch') onStart();
      move(event);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>): void => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event);
    },
    onMouseDown: (event: { preventDefault: () => void }): void =>
      event.preventDefault(),
  };
}
