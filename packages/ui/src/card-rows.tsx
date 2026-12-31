import { useContext, type ReactNode } from 'react';
import { CardRowsContext } from './card-rows-context.ts';
import { listRowClasses } from './list-row-classes.ts';

/**
 * A message or a loading state that stands between the rows of a card takes
 * the place of a row, so it has the inset and the divider of one. In all other
 * places it adds nothing.
 */
export function CardMessageRow({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return useContext(CardRowsContext) ? (
    <div className={listRowClasses('setting')}>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  ) : (
    children
  );
}
