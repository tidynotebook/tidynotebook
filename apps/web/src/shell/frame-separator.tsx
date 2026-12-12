import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Inset, focusOutlineInset, frameEdgeHover } from '@tidynotebook/ui';
import {
  panelLimits,
  panelWidth,
  type FrameEdge,
  type PanelSize,
} from './frame-size.ts';

export function FrameSeparator({
  edge,
  controls,
  size,
  preview,
  cancel,
  commit,
}: {
  readonly edge: FrameEdge;
  readonly controls: string;
  readonly size: PanelSize;
  readonly cancel: () => void;
  readonly preview: (size: PanelSize) => void;
  readonly commit: (size: PanelSize) => void;
}) {
  const drag = useRef<{
    element: HTMLDivElement;
    pointerId: number;
    start: number;
    original: PanelSize;
  } | null>(null);
  const [hint, setHint] = useState<'resize' | 'hide' | undefined>();
  const cancelDrag = useCallback(() => {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    if (active.element.hasPointerCapture(active.pointerId))
      active.element.releasePointerCapture(active.pointerId);
    cancel();
    setHint(undefined);
  }, [cancel]);
  useLayoutEffect(() => cancelDrag, [cancelDrag]);
  const limits = panelLimits[edge];
  const direction = edge === 'left' ? 1 : -1;

  function moveHint(edge: HTMLElement, y: number) {
    const bounds = edge.getBoundingClientRect();
    edge.style.setProperty(
      '--drag-hint-offset',
      Math.max(0, Math.min(bounds.height - 32, y - bounds.top + 12)) + 'px',
    );
  }
  function desired(x: number) {
    const active = drag.current;
    if (!active) return null;
    const change = (x - active.start) * direction;
    if (active.original.collapsed && change <= 0) return active.original;
    const width =
      (active.original.collapsed ? 0 : active.original.width) + change;
    return {
      width: panelWidth(edge, width),
      collapsed: !active.original.collapsed && width <= limits.min - 48,
    };
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-controls={controls}
      aria-label={edge === 'left' ? 'Sidebar width' : 'Side panel width'}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-valuenow={size.width}
      aria-valuetext={size.collapsed ? 'Hidden' : undefined}
      data-frame-edge={edge}
      data-drag={hint}
      className={`fixed top-frame-header bottom-0 z-50 w-2 touch-none select-none cursor-col-resize after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 ${focusOutlineInset} ${hint === 'hide' ? 'after:bg-danger' : hint ? 'after:bg-focus' : frameEdgeHover} ${edge === 'left' ? (size.collapsed ? 'left-0' : 'left-frame-sidebar -translate-x-1/2') : size.collapsed ? 'right-0' : 'right-frame-side translate-x-1/2'}`}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        moveHint(event.currentTarget, event.clientY);
        drag.current = {
          element: event.currentTarget,
          pointerId: event.pointerId,
          start: event.clientX,
          original: size,
        };
        setHint('resize');
      }}
      onPointerMove={(event) => {
        if (drag.current?.pointerId !== event.pointerId) return;
        moveHint(event.currentTarget, event.clientY);
        const next = desired(event.clientX);
        if (next) {
          preview({ ...next, collapsed: false });
          setHint(next.collapsed ? 'hide' : 'resize');
        }
      }}
      onPointerUp={(event) => {
        if (drag.current?.pointerId !== event.pointerId) return;
        const next = desired(event.clientX);
        if (next)
          commit(
            next.collapsed
              ? { ...drag.current.original, collapsed: true }
              : next,
          );
        drag.current = null;
        setHint(undefined);
      }}
      onLostPointerCapture={(event) => {
        if (drag.current?.pointerId !== event.pointerId) return;
        cancelDrag();
      }}
      onDoubleClick={() => commit({ width: limits.initial, collapsed: false })}
      onKeyDown={(event) => {
        const step = (event.shiftKey ? 64 : 16) * direction;
        let width = size.width;
        switch (event.key) {
          case 'Enter':
            event.preventDefault();
            commit({ ...size, collapsed: !size.collapsed });
            return;
          case 'Home':
            width = limits.min;
            break;
          case 'End':
            width = limits.max;
            break;
          case 'ArrowLeft':
            width -= step;
            break;
          case 'ArrowRight':
            width += step;
            break;
          default:
            return;
        }
        event.preventDefault();
        commit({ width: panelWidth(edge, width), collapsed: false });
      }}
    >
      {hint && (
        <Inset
          as="span"
          padX={2}
          padY={1}
          aria-hidden="true"
          className={`pointer-events-none absolute top-frame-hint w-max rounded-md text-secondary shadow-overlay ${edge === 'right' ? 'left-full translate-x-2' : 'right-full -translate-x-2'} ${hint === 'hide' ? 'bg-danger-fill text-on-danger' : 'border border-overlay-edge bg-overlay text-strong'}`}
        >
          {hint === 'hide' ? 'Release to hide' : `${size.width} px`}
        </Inset>
      )}
    </div>
  );
}
