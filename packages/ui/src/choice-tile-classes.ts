/** The tile of one choice of a group, such as a theme or a typeface. */
import { transitionSurface } from './motion.ts';

/**
 * The classes of a tile, chosen or not.
 *
 * The chosen tile takes the strong edge and a ring of the same colour and
 * never the accent fill. The label carries the focus outline, because the radio
 * is visually hidden.
 */
export function tileClassName(chosen: boolean): string {
  return `flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-md border bg-card text-body text-strong ${transitionSurface} has-focus-visible:focus-outline-inset ${
    chosen
      ? 'border-strong ring-1 ring-strong'
      : 'border-edge-line hover:bg-hover'
  }`;
}
