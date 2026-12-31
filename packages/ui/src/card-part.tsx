import type { ReactNode } from 'react';
import { CardRowsContext } from './card-rows-context.ts';
import { Inset } from './primitives.tsx';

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
      <Inset {...props} padX={{ fine: 0, coarse: 4 }} padY={3}>
        {children}
      </Inset>
    </CardRowsContext>
  );
}
