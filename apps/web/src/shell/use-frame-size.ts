import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  framePlacement,
  readPanelSize,
  type FrameEdge,
  type PanelSize,
} from './frame-size.ts';

function usePanel(edge: FrameEdge) {
  const key = edge === 'left' ? 'notesapp.sidebar' : 'notesapp.sideRegion';
  const [saved, setSaved] = useState(() => {
    try {
      return readPanelSize(edge, localStorage.getItem(key));
    } catch {
      return readPanelSize(edge, null);
    }
  });
  const [live, setLive] = useState<PanelSize | null>(null);
  const size = live ?? saved;
  const preview = useCallback((value: PanelSize) => setLive(value), []);
  const cancel = useCallback(() => setLive(null), []);
  const commit = useCallback(
    (next: PanelSize) => {
      setLive(null);
      setSaved(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* Device preferences can be unavailable in private browsing. */
      }
    },
    [key],
  );
  const toggle = useCallback(
    () => commit({ ...size, collapsed: !size.collapsed }),
    [size, commit],
  );
  return { size, saved, preview, cancel, commit, toggle };
}

export function useFrameSize() {
  const left = usePanel('left');
  const right = usePanel('right');
  const frame = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ frame: 0, measure: 0 });
  useLayoutEffect(() => {
    const root = frame.current;
    const probe = measure.current;
    if (!root || !probe) return;
    const update = () =>
      setBounds({ frame: root.clientWidth, measure: probe.offsetWidth });
    const observer = new ResizeObserver(update);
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
  return { frame, measure, left, right, bounds, ...placement };
}
