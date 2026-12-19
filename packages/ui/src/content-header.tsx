/** One fixed title row. Larger targets stay centered on the glyph slots. */
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Inline, Stack } from './primitives.tsx';
import { type InsetProps, type SpaceValue } from './space-classes.ts';
import { fixedRegionClasses } from './scroll-classes.ts';
import { useSettingsSurface } from './settings-surface.ts';
export function ContentHeader({
  children,
  className = '',
  pad,
  padX,
  padY,
  divider,
  ...props
}: ComponentPropsWithRef<'header'> &
  InsetProps & {
    readonly divider?: 'always' | 'overflow';
  }): ReactNode {
  const settings = useSettingsSurface();
  const persistent =
    divider === 'always' || (divider === undefined && settings);
  return (
    <Inline
      as="header"
      data-edge-always={persistent ? '' : undefined}
      {...props}
      pad={pad}
      padX={padX}
      padY={padY}
      gap={2}
      justify="between"
      className={`ui-settings-heading relative shrink-0 ${pad === undefined && padY === undefined ? 'coarse:h-touch-target' : ''} ${fixedRegionClasses('bottom')} ${className}`}
    >
      {children}
    </Inline>
  );
}
export function HeaderTitle({
  children,
  className = '',
  ...props
}: ComponentPropsWithRef<'div'>): ReactNode {
  return (
    <Stack {...props} gap={0.5} className={`min-w-0 flex-1 ${className}`}>
      {children}
    </Stack>
  );
}
export function HeaderSlot({
  children,
  className = '',
  side,
  targetWidth = false,
  ...props
}: ComponentPropsWithRef<'span'> & {
  readonly side?: 'leading' | 'trailing';
  /** Reserve the target width when text must not share its horizontal space. */
  readonly targetWidth?: boolean;
}): ReactNode {
  return (
    <span
      {...props}
      data-header-slot={side}
      className={`relative inline-flex h-6 ${targetWidth ? 'min-w-7 coarse:min-w-touch-target' : 'w-4'} shrink-0 items-center justify-center ${className}`}
    >
      {children}
    </span>
  );
}
/** One group owns its heading and its rows. A title block is another group. */
export function ContentGroups({
  children,
  gap = { fine: 6, coarse: 4 },
  ...props
}: ComponentPropsWithRef<'div'> & { readonly gap?: SpaceValue }): ReactNode {
  return (
    <Stack {...props} gap={gap}>
      {children}
    </Stack>
  );
}
