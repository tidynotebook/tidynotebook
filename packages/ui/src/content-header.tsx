/** One fixed title row. Larger targets stay centered on the glyph slots. */
import type { ComponentPropsWithRef, ReactNode } from 'react';
import {
  Inline,
  Stack,
  type InsetProps,
  type SpaceValue,
} from './primitives.tsx';
import { fixedRegionClasses } from './scroll-region.tsx';
import { useSettingsSurface } from './settings-layout.tsx';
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
  align = 'center',
  className = '',
  ...props
}: ComponentPropsWithRef<'div'> & {
  readonly align?: 'start' | 'center';
}): ReactNode {
  return (
    <Stack
      {...props}
      gap={0.5}
      className={`min-w-0 flex-1 ${align === 'center' ? 'coarse:pointer-events-none coarse:absolute coarse:inset-x-16 coarse:text-center' : ''} ${className}`}
    >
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
export function RowCopy({
  children,
  className = '',
  ...props
}: ComponentPropsWithRef<'div'>): ReactNode {
  return (
    <Stack
      {...props}
      gap={0.5}
      className={`ui-settings-copy min-w-0 flex-1 ${className}`}
    >
      {children}
    </Stack>
  );
}
export function RowControl({
  children,
  className = '',
  ...props
}: ComponentPropsWithRef<'div'>): ReactNode {
  return (
    <Inline
      {...props}
      gap={2}
      justify="end"
      className={`ui-settings-control h-7 max-w-3/5 shrink-0 coarse:h-5 ${className}`}
    >
      {children}
    </Inline>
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
