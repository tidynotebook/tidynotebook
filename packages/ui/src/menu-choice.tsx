import type { ReactNode } from 'react';
import { menuLeadingSlot } from './menu-row-classes.ts';
import { MenuRow, type MenuItem } from './menu-row.tsx';
import { Divider, Inline, Stack } from './primitives.tsx';

export function ChoiceRow({
  item,
}: {
  readonly item: MenuItem & { readonly selected: boolean };
}): ReactNode {
  return (
    <MenuRow
      item={item}
      leadingSlot={item.icon !== undefined}
      tabIndex={0}
      onRun={(choice) => choice.onSelect?.()}
    />
  );
}

export function MenuInformation({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}): ReactNode {
  return (
    <Stack gap={1} className={className} role="presentation">
      <Divider />
      <Inline gap={2} padX={{ fine: 2, coarse: 3 }} padY={1}>
        <span aria-hidden="true" className={menuLeadingSlot} />
        {children}
      </Inline>
    </Stack>
  );
}
