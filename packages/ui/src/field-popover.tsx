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
import { placeOverlay } from './overlay-position.ts';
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
}: {
  readonly id: string;
  readonly roomy?: boolean;
  readonly align?: 'start' | 'end';
  readonly label?: string;
  readonly anchor: RefObject<HTMLElement | null>;
  readonly onClose: () => void;
  readonly children: ReactNode;
}): ReactNode {
  const surface = useRef<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(min-width: 64rem)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia('(min-width: 64rem)');
    const change = (): void => setWide(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useLayoutEffect(() => {
    if (!wide) return;
    const position = (): void => {
      const field = anchor.current;
      const panel = surface.current;
      if (field === null || panel === null) return;
      const rect = field.getBoundingClientRect();
      const room = readVisibleArea();
      panel.style.width = `${String(Math.min(Math.max(rect.width, roomy ? 304 : 240), room.right - room.left - 16))}px`;
      const placement = placeOverlay({
        anchor: rect,
        overlay: { width: panel.offsetWidth, height: panel.scrollHeight },
        screen: room,
        align,
        ...(roomy ? { heightLimit: room.bottom - room.top } : {}),
      });
      panel.style.top = `${String(placement.top)}px`;
      panel.style.left = `${String(placement.left)}px`;
      panel.style.maxHeight = `${String(placement.maxHeight)}px`;
    };
    position();
    const observer = new window.ResizeObserver(position);
    if (surface.current !== null) observer.observe(surface.current);
    const stop = followVisibleArea(position);
    window.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      stop();
      window.removeEventListener('scroll', position, true);
    };
  }, [wide, anchor, align, roomy]);
  const close = useEffectEvent(() => onClose());
  useLayoutEffect(() => {
    const panel = surface.current;
    if (!panel || label === undefined) return;
    if (!roomy) {
      panel.focus();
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
      (
        all.find(
          (control) => control.getAttribute('aria-pressed') === 'true',
        ) ??
        all[0] ??
        panel
      )?.focus();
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
    window.addEventListener('keydown', keys, true);
    return () => {
      cancelAnimationFrame(frame);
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
      data-dialog-escape="local"
      className={
        wide
          ? `fixed z-50 overflow-y-auto rounded-lg border border-overlay-edge bg-overlay p-1 shadow-overlay state-overlay outline-none`
          : `rounded-lg border border-overlay-edge bg-overlay p-1 shadow-overlay state-overlay outline-none`
      }
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {children}
    </div>
  );
  if (!wide) return panel;
  const target = anchor.current?.closest('[role="dialog"]') ?? document.body;
  return createPortal(panel, target);
}
