import type { ReactNode } from 'react';
import { Inset } from '@tidynotebook/ui';

/** A line of words in the sidebar, on the text edge of the rows around it. */
export function SidebarMessage({
  tone = 'status',
  live = tone === 'problem',
  className = '',
  children,
}: {
  readonly tone?: 'status' | 'problem';
  /** A screen reader says the words when they appear. */
  readonly live?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <Inset
      as="p"
      padX={{ fine: 2, coarse: 3 }}
      padY={1}
      role={live ? (tone === 'problem' ? 'alert' : 'status') : undefined}
      className={`text-secondary ${tone === 'problem' ? 'text-danger' : 'text-muted'} ${className}`}
    >
      {children}
    </Inset>
  );
}
