/** A field popup: over the content on desktop, in the sheet on a phone. */
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { menuSurfaceClassName } from './control-classes.ts';
import {
  overlayMargin,
  placeOverlay,
  readOverlayAnchor,
  readOverlayColumn,
} from './overlay-position.ts';
import { followVisibleArea, readVisibleArea } from './visible-area.ts';

/** Keeps a field choice in its dialog and outside its scrolling content. */
export function FieldPopover({
  id,
  anchor,
  align = 'start',
  roomy = false,
  label,
  onClose,
  children,
  footer,
}: {
  readonly id: string;
  readonly roomy?: boolean;
  readonly align?: 'start' | 'end';
  readonly label?: string;
  readonly anchor: RefObject<HTMLElement | null>;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}): ReactNode {
  const surface = useRef<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(
    () =>
      roomy ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(min-width: 64rem)').matches),
  );
  useEffect(() => {
    const media = window.matchMedia('(min-width: 64rem)');
    const change = (): void => setWide(roomy || media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, [roomy]);
  useLayoutEffect(() => {
    if (!wide) return;
    const panel = surface.current;
    if (panel === null) return;
    const topLayer = typeof panel.showPopover === 'function';
    if (topLayer) panel.showPopover();
    const position = (): void => {
      const field = anchor.current;
      if (field === null) return;
      const rect = readOverlayAnchor(field);
      const room = readVisibleArea();
      const column = readOverlayColumn(field);
      const limit =
        Math.min(room.right - overlayMargin, column?.right ?? Infinity) -
        Math.max(room.left + overlayMargin, column?.left ?? -Infinity);
      panel.style.width = `${String(Math.min(Math.max(rect.width, roomy ? 304 : 240), limit))}px`;
      panel.style.maxHeight = '';
      const size = panel.getBoundingClientRect();
      const placement = placeOverlay({
        anchor: rect,
        overlay: size,
        screen: room,
        align,
        ...(column && { column }),
        ...(roomy ? { heightLimit: room.bottom - room.top } : {}),
      });
      panel.style.top = `${String(placement.top)}px`;
      panel.style.left = `${String(placement.left)}px`;
      panel.style.maxHeight = `${String(placement.maxHeight)}px`;
    };
    position();
    const observer = new window.ResizeObserver(position);
    observer.observe(panel);
    if (anchor.current !== null) observer.observe(anchor.current);
    const stop = followVisibleArea(position);
    const followAnchor = (event: Event): void => {
      if (!(event.target instanceof Node) || !panel.contains(event.target))
        position();
    };
    window.addEventListener('scroll', followAnchor, true);
    return () => {
      observer.disconnect();
      stop();
      window.removeEventListener('scroll', followAnchor, true);
      if (topLayer) panel.hidePopover();
    };
  }, [wide, anchor, align, roomy]);
  const close = useEffectEvent(() => onClose());
  useLayoutEffect(() => {
    const panel = surface.current;
    if (!panel || label === undefined) return;
    if (!roomy) {
      panel.focus({ preventScroll: true });
      return;
    }
    const controls = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
        ),
      ).filter(
        (control) => control.tabIndex >= 0 && control.getClientRects().length,
      );
    function start() {
      const all = controls();
      (all[0] ?? panel)?.focus({ preventScroll: true });
    }
    start();
    function keys(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const all = controls(),
        first = all[0],
        last = all.at(-1);
      if (
        !panel?.contains(document.activeElement) ||
        !first ||
        (event.shiftKey
          ? document.activeElement === first
          : document.activeElement === last)
      ) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
    const frame = requestAnimationFrame(() => {
      if (!panel.contains(document.activeElement)) start();
    });
    const focusRecovery = new MutationObserver(() => {
      if (document.activeElement === document.body) start();
    });
    focusRecovery.observe(panel, { childList: true, subtree: true });
    window.addEventListener('keydown', keys, true);
    return () => {
      cancelAnimationFrame(frame);
      focusRecovery.disconnect();
      window.removeEventListener('keydown', keys, true);
    };
  }, [label, roomy]);
  useEffect(() => {
    const outside = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !surface.current?.contains(event.target) &&
        !anchor.current?.contains(event.target)
      ) {
        if (roomy) event.preventDefault();
        close();
      }
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [anchor, roomy]);
  const panel = (
    <div
      id={id}
      ref={surface}
      role={label === undefined ? undefined : 'dialog'}
      aria-label={label}
      tabIndex={label === undefined ? undefined : -1}
      popover={wide ? 'manual' : undefined}
      data-dialog-escape="local"
      data-overlay-align={align}
      className={`${menuSurfaceClassName(roomy)} text-strong outline-none ${wide ? 'fixed inset-auto z-50 m-0 max-h-none max-w-none' : ''} ${footer ? 'flex flex-col overflow-hidden' : wide ? 'overflow-x-hidden overflow-y-auto' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {footer ? (
        <>
          <div
            data-picker-body=""
            className="min-h-0 overflow-x-hidden overflow-y-auto"
          >
            {children}
          </div>
          {footer}
        </>
      ) : (
        children
      )}
    </div>
  );
  if (!wide) return panel;
  const target = anchor.current?.closest('[role="dialog"]') ?? document.body;
  return createPortal(panel, target);
}
