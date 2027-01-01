import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useViewSwitch } from '../app/use-view-switch.ts';
import { focusMode } from '../lib/view-switch.ts';
import {
  framePlacement,
  readPanelSize,
  type FrameEdge,
  type PanelSize,
} from './frame-size.ts';

/** `hidden` hides the panel for now. A choice of the person ends that. */
function usePanel(edge: FrameEdge, hidden: boolean, chosen: () => void) {
  const key = edge === 'left' ? 'notesapp.sidebar' : 'notesapp.sideRegion';
  const [saved, setSaved] = useState(() => {
    try {
      return readPanelSize(edge, localStorage.getItem(key));
    } catch {
      return readPanelSize(edge, null);
    }
  });
  const [live, setLive] = useState<PanelSize | null>(null);
  const size = useMemo(
    () => live ?? (hidden ? { ...saved, collapsed: true } : saved),
    [live, hidden, saved],
  );
  const preview = useCallback((value: PanelSize) => setLive(value), []);
  const cancel = useCallback(() => setLive(null), []);
  const commit = useCallback(
    (next: PanelSize) => {
      setLive(null);
      setSaved(next);
      chosen();
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* Device preferences can be unavailable in private browsing. */
      }
    },
    [key, chosen],
  );
  const toggle = useCallback(
    () => commit({ ...size, collapsed: !size.collapsed }),
    [size, commit],
  );
  return { size, saved, preview, cancel, commit, toggle };
}

const endFocusMode = (): void => focusMode.set(false);

/** Focus mode hides both panels, but only beside a note. */
export function useFrameSize(onNote: boolean) {
  const panelsHidden = useViewSwitch(focusMode) && onNote;
  const left = usePanel('left', panelsHidden, endFocusMode);
  const right = usePanel('right', panelsHidden, endFocusMode);
  const frame = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ frame: 0, measure: 0 });
  const [settled, setSettled] = useState(false);
  useLayoutEffect(() => {
    const root = frame.current;
    const probe = measure.current;
    if (!root || !probe) return;
    const update = () =>
      setBounds({ frame: root.clientWidth, measure: probe.offsetWidth });
    // The observer calls for the first time after the layout of the measured
    // frame, so a panel that starts in its place does not slide there.
    const observer = new ResizeObserver(() => {
      update();
      setSettled(true);
    });
    observer.observe(root);
    observer.observe(probe);
    update();
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    frame.current?.style.setProperty(
      '--frame-sidebar-width',
      left.size.width + 'px',
    );
    frame.current?.style.setProperty(
      '--frame-side-width',
      right.size.width + 'px',
    );
  }, [left.size.width, right.size.width]);
  const placement = framePlacement(
    bounds.frame,
    bounds.measure,
    left.saved.width,
    right.saved.width,
    left.saved.collapsed,
  );
  return {
    frame,
    measure,
    left,
    right,
    bounds,
    settled,
    panelsHidden,
    ...placement,
  };
}
