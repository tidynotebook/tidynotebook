/**
 * The motion of the application.
 *
 * Tailwind gives easing a theme namespace and a duration none, so a duration
 * written in a class is a bare number that no rule can hold. This module is
 * the answer, and it takes the form that `pageGutter` in `./layout.tsx`
 * already uses: one name, stated once, read by everything that moves. The
 * easing values live with the other central scales in
 * `packages/ui/src/theme.css`.
 *
 * Every name carries `motion-safe`, so the preference of the person is held
 * by the scale and never by the caller. `tools/checks/check-design-rules.mjs`
 * refuses a transition, a duration, and an easing utility everywhere else.
 */

/**
 * How a surface answers a pointer or the keyboard.
 *
 * A hover fill, a row mark, and a text colour use this. It is short, because
 * a person has already decided by the time it ends.
 */
export const transitionSurface =
  'motion-safe:transition-colors motion-safe:duration-100 motion-safe:ease-quick';

/**
 * How a panel of the frame slides.
 *
 * The navigation drawer is the one panel of the product. It travels the whole
 * width of itself, so it takes the long step and the settling easing.
 */
const panelTiming = 'motion-safe:duration-panel motion-safe:ease-soft';

export const transitionPanel = `motion-safe:transition-(--transition-property-panel) ${panelTiming}`;

export const transitionPanelScrim = `motion-safe:transition-opacity ${panelTiming}`;

/**
 * How a sheet of the frame rises from the lower edge, with the scrim behind it.
 *
 * It takes the timing of the shared phone sheet, so the two sheets of a phone
 * arrive in the same way.
 */
export const transitionSheet = `motion-safe:transition-transform ${panelTiming} motion-safe:starting:translate-y-full`;

export const transitionSheetScrim = `${transitionPanelScrim} motion-safe:starting:opacity-0`;

/**
 * How a small part of a control moves to its other state: the arrow of a
 * group turns, and the thumb of a switch travels.
 */
export const transitionState =
  'motion-safe:transition motion-safe:duration-120 motion-safe:ease-quick';

/**
 * How a raised thing arrives.
 *
 * A menu, a dialog, and a toast are put into the document when a person opens
 * them, so the browser gives them their first style from `@starting-style`
 * and fades them in with no state of their own. Nothing moves, because a
 * panel that slides under the pointer moves the target a person is aiming at.
 */
export const transitionRaise =
  'motion-safe:transition-opacity motion-safe:duration-150 motion-safe:ease-soft motion-safe:starting:opacity-0';

/**
 * How a compact confirmation enters the place of the action that opened it.
 *
 * The controls travel one short step from the right and fade in. The parent
 * keeps their full width before and after the change, so the row does not
 * move while the person chooses.
 */
export const transitionAction =
  'motion-safe:transition motion-safe:duration-150 motion-safe:ease-soft motion-safe:starting:translate-x-2 motion-safe:starting:opacity-0';

const buildStep =
  'motion-safe:transition motion-safe:duration-150 motion-safe:ease-soft motion-safe:starting:translate-y-1 motion-safe:starting:opacity-0';

/** How the arrows of a new priority build, from the lowest to the highest. */
export const transitionBuild = [
  buildStep,
  `${buildStep} motion-safe:delay-75`,
  `${buildStep} motion-safe:delay-150`,
] as const;

/**
 * The milliseconds of a CSS time. A production build writes `.2s` where the
 * stylesheet says `200ms`, so the number alone tells nothing.
 */
export function cssMilliseconds(time: string): number {
  const [, number, unit] = /^([\d.]+)(ms|s)$/.exec(time.trim()) ?? [];
  const value = Number(number);
  if (Number.isNaN(value)) return 0;
  return unit === 's' ? value * 1000 : value;
}

/** Pointer gestures use the same timing as the frame transition. */
export function panelMotion(panel: HTMLElement): KeyframeAnimationOptions {
  const style = getComputedStyle(panel);
  return {
    duration: cssMilliseconds(
      style.getPropertyValue('--transition-duration-panel'),
    ),
    easing: style.getPropertyValue('--ease-soft').trim() || 'ease',
  };
}

/** How far an element is from its place now, also in the middle of a movement. */
export function shiftOf(element: Element): DOMMatrixReadOnly {
  return new DOMMatrixReadOnly(getComputedStyle(element).transform);
}

/** Scroll shadows change while content passes under a fixed region. */
export const transitionScrollEdge =
  'before:transition-shadow before:duration-120 motion-reduce:before:transition-none after:transition-shadow after:duration-120 motion-reduce:after:transition-none';

/** A scroll cue follows hidden content with the region edge timing. */
export const transitionScrollCue =
  'transition-opacity duration-120 motion-reduce:transition-none';

export const frameEdgeHover =
  'hover:after:bg-focus hover:after:transition-colors hover:after:duration-0 hover:after:delay-150';
