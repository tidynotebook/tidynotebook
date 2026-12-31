import type { ReactNode } from 'react';
import { CardRowsContext } from './card-rows-context.ts';
import { Divider, Inset } from './primitives.tsx';

/** A part of a card that is not a row, with the inset of the rows. */
export function CardPart({
  children,
  ...props
}: {
  readonly children: ReactNode;
  readonly as?: 'div' | 'section';
  readonly 'aria-label'?: string;
}): ReactNode {
  return (
    <CardRowsContext value={false}>
      <Inset {...props} padY={3} className="coarse:px-4">
        {children}
      </Inset>
    </CardRowsContext>
  );
}

/** The line between two parts of a card, with the inset of the rows. */
export function CardPartDivider(): ReactNode {
  return (
    <div className="coarse:px-4">
      <Divider />
    </div>
  );
}
