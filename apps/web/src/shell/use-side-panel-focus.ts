import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

const focusable =
  'button:not(:disabled), a[href], input:not(:disabled), select, textarea, [tabindex="0"]';

/** The focus that enters the side panel, and the control that gets it back. */
export function useSidePanelFocus({
  target,
  visible,
  overlay,
  closeButton,
}: {
  target: HTMLElement | null;
  visible: boolean;
  overlay: boolean;
  closeButton: RefObject<HTMLButtonElement | null>;
}) {
  const opener = useRef<HTMLElement | null>(null);
  /** The focus that waits for the panel, and the field it names. */
  const pending = useRef<{ readonly field: string | null } | null>(null);
  const [request, setRequest] = useState(0);
  /** Moves the focus into the panel when it shows. */
  const enter = useCallback(
    (from: HTMLElement | null, field: string | null) => {
      opener.current = from;
      pending.current = { field };
      setRequest((count) => count + 1);
    },
    [],
  );
  const forget = useCallback(() => {
    opener.current = null;
    pending.current = null;
  }, []);
  /** Gives the focus back once the page behind the panel is not inert. */
  const leave = (fallback: RefObject<HTMLElement | null>) => {
    const back = opener.current;
    opener.current = null;
    window.requestAnimationFrame(() =>
      (back?.isConnected ? back : fallback.current)?.focus(),
    );
  };
  useEffect(() => {
    if (!visible || !pending.current) return;
    const { field } = pending.current;
    pending.current = null;
    // The panel content can mount a few frames after it shows, such as the
    // details of a task that the same press selected.
    let frames = 0;
    let frame = 0;
    const place = () => {
      const named = field ? document.getElementById(field) : null;
      const next =
        (named?.matches(focusable)
          ? named
          : named?.querySelector<HTMLElement>(focusable)) ??
        (field && frames < 30
          ? null
          : overlay
            ? closeButton.current
            : target?.querySelector<HTMLElement>(focusable));
      if (next) next.focus();
      else if (frames++ < 30) frame = window.requestAnimationFrame(place);
    };
    frame = window.requestAnimationFrame(place);
    return () => window.cancelAnimationFrame(frame);
  }, [visible, request, overlay, target, closeButton]);
  return { enter, forget, leave };
}
