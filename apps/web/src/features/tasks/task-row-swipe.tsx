import { useEffect, useEffectEvent, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CalendarIcon, panelMotion, shiftOf } from '@tidynotebook/ui';
import {
  swipeDistance,
  swipeOffset,
  swipeOpens,
  swipeStarts,
} from './row-swipe.ts';

type Swipe = {
  readonly row: HTMLElement;
  readonly pointer: number;
  /** Where the finger is when the row is at its place. */
  x: number;
  readonly y: number;
  active: boolean;
  offset: number;
};

/**
 * Follows a swipe to the left on a row of a task, and asks for the new day of
 * the task when the row went far enough.
 */
export function TaskRowSwipe({
  open,
}: {
  open: (key: string, row: HTMLElement) => void;
}) {
  const hint = useRef<HTMLDivElement>(null);
  const opened = useEffectEvent(open);
  useEffect(() => {
    let swipe: Swipe | null = null;

    function paint({ row, offset }: Swipe) {
      row.style.transform = offset ? `translateX(${-offset}px)` : '';
      const layer = hint.current;
      if (!layer) return;
      const box = row.getBoundingClientRect();
      layer.hidden = !offset;
      layer.style.top = `${box.top}px`;
      layer.style.left = `${box.right}px`;
      layer.style.height = `${box.height}px`;
      layer.style.width = `${offset}px`;
      layer.toggleAttribute('data-ready', swipeOpens(offset));
    }

    function down(event: PointerEvent) {
      if (event.pointerType !== 'touch') return;
      // A second finger is a zoom, not a swipe.
      if (!event.isPrimary) return stop();
      const target = event.target instanceof Element ? event.target : null;
      const row = target?.closest<HTMLElement>('[data-task-swipe]');
      swipe = row
        ? {
            row,
            pointer: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            active: false,
            offset: 0,
          }
        : null;
    }

    function move(event: PointerEvent) {
      if (!swipe || swipe.pointer !== event.pointerId) return;
      let x = event.clientX - swipe.x;
      if (!swipe.active) {
        const starts = swipeStarts(x, event.clientY - swipe.y);
        if (starts === null) return;
        if (!starts) {
          swipe = null;
          return;
        }
        swipe.active = true;
        const from = swipeDistance(Math.max(0, -shiftOf(swipe.row).m41));
        for (const animation of swipe.row.getAnimations()) animation.cancel();
        swipe.x += from;
        x -= from;
      }
      swipe.offset = swipeOffset(x);
      paint(swipe);
    }

    function stop() {
      const last = swipe;
      swipe = null;
      if (!last?.active) return;
      const { row, offset } = last;
      paint({ ...last, offset: 0 });
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        row.animate(
          [{ transform: `translateX(${-offset}px)` }, { transform: 'none' }],
          panelMotion(row),
        );
    }

    function up(event: PointerEvent) {
      if (!swipe || swipe.pointer !== event.pointerId) return;
      const { row, active, offset } = swipe;
      stop();
      const key = row.dataset.taskSwipe;
      if (active && key && swipeOpens(offset)) opened(key, row);
    }

    document.addEventListener('pointerdown', down);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', stop);
    return () => {
      stop();
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', stop);
    };
  }, []);
  return createPortal(
    <div
      ref={hint}
      hidden
      aria-hidden="true"
      className="pointer-events-none fixed z-10 flex items-center justify-center overflow-hidden bg-hover text-strong data-ready:bg-accent-fill data-ready:text-on-accent [&[hidden]]:hidden"
    >
      <CalendarIcon className="shrink-0" />
    </div>,
    document.body,
  );
}
