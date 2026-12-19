import {
  type DiagramTheme,
  type DiagramSize,
  createDiagramFrame,
} from './frame.ts';
import { type ReactNode, useRef, useLayoutEffect } from 'react';

export type Options = {
  readonly source: string;
  readonly theme: DiagramTheme;
  readonly framePath: string;
};

export function Drawing({
  options,
  scale,
  onSize,
  onError,
}: {
  readonly options: Options;
  readonly scale: number;
  readonly onSize: (size: DiagramSize) => void;
  readonly onError: () => void;
}): ReactNode {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<ReturnType<typeof createDiagramFrame> | null>(null);
  const callbacks = useRef({ onSize, onError });
  callbacks.current = { onSize, onError };
  useLayoutEffect(() => {
    const target = host.current;
    if (!target) return;
    const frame = createDiagramFrame({
      ...options,
      expanded: true,
      onSize: (size) => callbacks.current.onSize(size),
      onFailure: () => callbacks.current.onError(),
    });
    handle.current = frame;
    target.append(frame.element);
    return () => {
      handle.current = null;
      frame.dispose();
    };
  }, [options]);
  useLayoutEffect(() => handle.current?.setScale(scale), [scale]);
  return <div ref={host} className="shrink-0" />;
}
