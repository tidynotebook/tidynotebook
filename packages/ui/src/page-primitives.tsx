import {
  createElement,
  type ComponentPropsWithRef,
  type ReactNode,
} from 'react';
import type { FrameProps, Tag } from './primitives.tsx';
import {
  compositionData,
  insetClasses,
  spaceClasses,
  type InsetProps,
  type SpaceValue,
} from './space-classes.ts';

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

export function CanvasImage({
  alt,
  ...props
}: ComponentPropsWithRef<'img'> & { readonly alt: string }): ReactNode {
  return <img {...props} alt={alt} />;
}
