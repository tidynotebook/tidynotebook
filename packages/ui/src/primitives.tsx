import {
  createElement,
  type ComponentPropsWithRef,
  type ReactNode,
  type ElementType,
} from 'react';
import {
  type InsetProps,
  type SpaceValue,
  compositionData,
  spaceClasses,
  insetClasses,
} from './space-classes.ts';
/** Typed composition. Spacing belongs to a parent, not to a feature class. */

const aligns = {
  start: 'items-start',
  center: 'items-center',
  'safe-center': 'items-center-safe',
  end: 'items-end',
  stretch: 'items-stretch',
  baseline: 'items-baseline',
} as const;
const justifies = {
  start: 'justify-start',
  center: 'justify-center',
  'safe-center': 'justify-center-safe',
  end: 'justify-end',
  between: 'justify-between',
} as const;
type Tag = ElementType;
type FrameProps<T extends Tag> = {
  readonly as?: T;
  readonly children?: ReactNode;
  readonly className?: string | undefined;
} & Omit<ComponentPropsWithRef<T>, 'as' | 'children' | 'className'>;
export function Stack<T extends Tag = 'div'>({
  as,
  children,
  className = '',
  gap = 0,
  align = 'stretch',
  fill = false,
  pad,
  padX,
  padY,
  ...rest
}: FrameProps<T> &
  InsetProps & {
    readonly gap?: SpaceValue;
    readonly align?: keyof typeof aligns;
    readonly fill?: boolean;
  }): ReactNode {
  return createElement(
    as ?? 'div',
    {
      ...rest,
      ...compositionData('stack', { pad, padX, padY, gap }),
      className: `flex flex-col ${fill ? 'flex-1 overflow-hidden' : ''} ${aligns[align]} ${spaceClasses('gap', gap)} ${insetClasses({ pad, padX, padY })} ${className}`,
    },
    children,
  );
}
export function Inline<T extends Tag = 'div'>({
  as,
  children,
  className = '',
  gap = 0,
  gapX,
  gapY,
  align = 'center',
  justify = 'start',
  wrap = false,
  pad,
  padX,
  padY,
  ...rest
}: FrameProps<T> &
  InsetProps & {
    readonly gap?: SpaceValue;
    readonly gapX?: SpaceValue;
    readonly gapY?: SpaceValue;
    readonly align?: keyof typeof aligns;
    readonly justify?: keyof typeof justifies;
    readonly wrap?: boolean;
  }): ReactNode {
  return createElement(
    as ?? 'div',
    {
      ...rest,
      ...compositionData('inline', { pad, padX, padY, gap, gapX, gapY }),
      className: `flex ${wrap ? 'flex-wrap' : 'flex-nowrap'} ${aligns[align]} ${justifies[justify]} ${spaceClasses('gap', gap)} ${spaceClasses('gx', gapX)} ${spaceClasses('gy', gapY)} ${insetClasses({ pad, padX, padY })} ${className}`,
    },
    children,
  );
}
/**
 * One group of actions, such as a primary and a secondary button.
 *
 * Its actions stand the related distance apart (8 px), closer than the
 * groups around them, so a person reads them as one choice. It is the last
 * group of its card or form.
 */
export function ActionGroup<T extends Tag = 'div'>({
  as,
  children,
  className = '',
  ...rest
}: FrameProps<T>): ReactNode {
  return createElement(
    as ?? 'div',
    {
      ...rest,
      ...compositionData('action-group', { gap: 2 }),
      className: `flex flex-col items-stretch gap-2 ${className}`,
    },
    children,
  );
}
/**
 * Checkboxes that stand one above the other.
 *
 * Under a coarse pointer each checkbox has a 44 px target, and a 12 px gap
 * lets 2 targets overlap. The coarse gap is 24 px, so each touch reaches only
 * one checkbox. A fine pointer keeps the field gap.
 */
export function CheckboxStack<T extends Tag = 'div'>({
  as,
  children,
  className = '',
  ...rest
}: FrameProps<T>): ReactNode {
  return createElement(
    as ?? 'div',
    {
      ...rest,
      ...compositionData('checkbox-stack', { gap: { fine: 3, coarse: 6 } }),
      className: `flex flex-col gap-3 coarse:gap-6 ${className}`,
    },
    children,
  );
}
export function Inset<T extends Tag = 'div'>({
  as,
  children,
  className = '',
  pad,
  padX,
  padY,
  ...rest
}: FrameProps<T> & InsetProps): ReactNode {
  return createElement(
    as ?? 'div',
    {
      ...rest,
      ...compositionData('inset', { pad, padX, padY }),
      className: `${insetClasses({ pad, padX, padY })} ${className}`,
    },
    children,
  );
}
export function Grid<T extends Tag = 'div'>({
  as,
  children,
  className = '',
  gap = 0,
  pad,
  padX,
  padY,
  ...rest
}: FrameProps<T> & InsetProps & { readonly gap?: SpaceValue }): ReactNode {
  return createElement(
    as ?? 'div',
    {
      ...rest,
      ...compositionData('grid', { pad, padX, padY, gap }),
      className: `grid ${spaceClasses('gap', gap)} ${insetClasses({ pad, padX, padY })} ${className}`,
    },
    children,
  );
}
export function Divider({
  className = '',
}: {
  readonly className?: string | undefined;
}): ReactNode {
  return (
    <div
      role="separator"
      className={`h-px w-full shrink-0 bg-edge-subtle ${className}`}
    />
  );
}
export function Panel<T extends Tag = 'div'>({
  as,
  pad = { fine: 2, coarse: 3 },
  regions = false,
  children,
  className = '',
  ...rest
}: FrameProps<T> & {
  readonly pad?: SpaceValue | undefined;
  readonly regions?: boolean;
}): ReactNode {
  return createElement(
    as ?? 'div',
    {
      ...rest,
      ...compositionData('panel', { pad, gap: pad }),
      className: `${regions ? 'grid h-full min-w-0 flex-1 grid-cols-1 grid-rows-sidebar overflow-clip' : 'flex flex-col'} ${spaceClasses('gap', pad)} ${insetClasses({ pad })} bg-panel ${className}`,
    },
    children,
  );
}
export function Toolbar({
  floating = false,
  trailing,
  children,
  className = '',
}: {
  readonly floating?: boolean;
  readonly trailing?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}): ReactNode {
  const content = (
    <Inline
      gap={floating ? 1 : 0.5}
      pad={floating ? 1 : 0}
      wrap={false}
      justify={floating ? 'center' : 'start'}
      className={`${floating ? 'w-fit max-w-full rounded-lg border border-overlay-edge bg-overlay state-overlay text-strong shadow-overlay' : ''} ${className}`}
    >
      {floating ? (
        <Inline gap={1} wrap justify="center" className="min-w-0 flex-1">
          {children}
        </Inline>
      ) : (
        children
      )}
      {trailing === undefined ? null : (
        <span className="shrink-0 self-start">{trailing}</span>
      )}
    </Inline>
  );
  return floating ? (
    <div className="absolute inset-x-3 top-3 flex justify-center">
      {content}
    </div>
  ) : (
    content
  );
}
export function IconSlot({
  children,
  className = '',
}: {
  readonly children?: ReactNode;
  readonly className?: string | undefined;
}): ReactNode {
  return (
    <span
      className={`relative inline-flex size-icon-inline shrink-0 items-center justify-center ${className}`}
    >
      {children}
    </span>
  );
}
export function FieldValue({
  icon,
  children,
}: {
  readonly icon?: ReactNode;
  readonly children?: ReactNode;
}): ReactNode {
  return (
    <>
      <span aria-hidden="true" className="inline-flex shrink-0 text-muted">
        <IconSlot className="glyph:size-icon-property">{icon}</IconSlot>
      </span>
      <span data-field-value="" className="min-w-0 wrap-anywhere text-body">
        {children}
      </span>
    </>
  );
}
export function Rail<T extends Tag = 'nav'>({
  as,
  children,
  className = '',
  ...rest
}: FrameProps<T>): ReactNode {
  return createElement(
    as ?? 'nav',
    {
      ...rest,
      className: `grid w-12 shrink-0 grid-rows-sidebar justify-items-center py-2 ${className}`,
    },
    children,
  );
}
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
export function PanelHeader({
  children,
  className = '',
}: {
  readonly children: ReactNode;
  readonly className?: string | undefined;
}): ReactNode {
  return (
    <Inline
      as="header"
      align="center"
      justify="between"
      className={`h-11 shrink-0 ${className}`}
    >
      {children}
    </Inline>
  );
}
/** A public page can grow beyond one viewport without losing its center. */
export function Viewport<T extends Tag = 'div'>(
  props: ComponentPropsWithRef<T> & {
    readonly as?: T;
    readonly children?: ReactNode;
    readonly className?: string;
    readonly gap?: SpaceValue;
    readonly align?: keyof typeof aligns;
  } & InsetProps,
): ReactNode {
  return <Stack {...props} className={`min-h-dvh ${props.className ?? ''}`} />;
}
export function CanvasImage({
  alt,
  ...props
}: ComponentPropsWithRef<'img'> & { readonly alt: string }): ReactNode {
  return <img {...props} alt={alt} />;
}
