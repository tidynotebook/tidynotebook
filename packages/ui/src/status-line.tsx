import { createElement, type ReactNode } from 'react';
import type { FrameProps, Tag } from './primitives.tsx';

export function StatusLine<T extends Tag = 'div'>({
  as,
  children,
  className = '',
  ...rest
}: FrameProps<T>): ReactNode {
  return createElement(
    as ?? 'div',
    {
      ...rest,
      className: `flex w-full shrink-0 items-center gap-2 px-2 py-2 text-secondary narrow-coarse:px-3 ${as === 'button' ? 'coarse:py-touch-row' : ''} ${className}`,
    },
    children,
  );
}
