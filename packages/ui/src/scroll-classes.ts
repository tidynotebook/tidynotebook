import { transitionScrollEdge } from './motion.ts';

export function horizontalScrollFadeClassName(
  surface: 'page' | 'raised-card',
): string {
  const background =
    surface === 'page'
      ? 'data-scroll-start:before:from-app data-scroll-end:after:from-app'
      : 'data-scroll-start:before:from-card-raised data-scroll-end:after:from-card-raised';
  return `relative data-scroll-start:before:pointer-events-none data-scroll-start:before:absolute data-scroll-start:before:inset-y-0 data-scroll-start:before:left-0 data-scroll-start:before:z-10 data-scroll-start:before:w-3 data-scroll-start:before:bg-linear-to-r data-scroll-start:before:to-transparent data-scroll-end:after:pointer-events-none data-scroll-end:after:absolute data-scroll-end:after:inset-y-0 data-scroll-end:after:right-0 data-scroll-end:after:z-10 data-scroll-end:after:w-3 data-scroll-end:after:bg-linear-to-l data-scroll-end:after:to-transparent ${background}`;
}

export function fixedRegionClasses(edge: 'top' | 'bottom' | 'both'): string {
  // Hairlines mark overflow, or a persistent sidebar edge, without taking space.
  // Only the shadow follows the scroll sentinels.
  // Transition utilities create both pseudo elements. Keep both outside the
  // layout even when this region paints only one edge.
  const base =
    'relative z-10 shrink-0 after:pointer-events-none after:absolute before:pointer-events-none before:absolute before:inset-x-0 before:h-4 before:border-edge-subtle before:opacity-0 data-scroll-overflow:before:opacity-100 data-edge-always:before:opacity-100';
  return `${base} ${transitionScrollEdge} ${edge === 'top' ? 'before:top-0 before:border-t data-edge-top:before:shadow-edge-top' : edge === 'bottom' ? 'before:bottom-0 before:border-b data-edge-bottom:before:shadow-edge-bottom' : 'before:top-0 before:border-t after:pointer-events-none after:absolute after:inset-x-0 after:h-4 after:border-b after:border-edge-subtle after:opacity-0 data-scroll-overflow:after:opacity-100 data-edge-always:after:opacity-100 after:bottom-0 data-edge-top:before:shadow-edge-top data-edge-bottom:after:shadow-edge-bottom'}`;
}
