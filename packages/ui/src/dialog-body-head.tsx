import type { ReactNode } from 'react';
import { Stack } from './primitives.tsx';

/**
 * The part of a `DialogBody` that stays while the rest scrolls, such as a
 * search field. It covers the room for a focus ring above it, so the text that
 * scrolls does not show there.
 */
export function DialogBodyHead({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return (
    <Stack gap={1} className="sticky -top-1 z-10 -mt-1 bg-card pt-1">
      {children}
    </Stack>
  );
}
