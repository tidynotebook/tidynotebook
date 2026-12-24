/** One picture of a group of choices, such as a theme or a typeface. */
import type { ReactNode } from 'react';
import { CheckIcon } from './icons.tsx';
import { transitionSurface } from './motion.ts';
import { Inline } from './primitives.tsx';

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

/** A tile that shows a few letters of a typeface over its name. */
export function TypefaceTile({
  group,
  value,
  name,
  typefaceClassName,
  chosen,
  onChoose,
}: {
  /** The name of the radio group. */
  readonly group: string;
  readonly value: string;
  readonly name: string;
  /** The utility of the typeface, such as `font-mono`. */
  readonly typefaceClassName: string;
  readonly chosen: boolean;
  readonly onChoose: () => void;
}): ReactNode {
  return (
    <label className={tileClassName(chosen)}>
      <input
        className="sr-only"
        type="radio"
        name={group}
        value={value}
        checked={chosen}
        onChange={onChoose}
      />
      <span
        aria-hidden="true"
        className={`flex h-14 items-center justify-center text-note-h1 ${typefaceClassName}`}
      >
        Aa
      </span>
      <Inline as="span" padY={2} padX={2} gap={1} align="center">
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {chosen ? (
          <span className="inline-flex items-center" aria-hidden="true">
            <CheckIcon />
          </span>
        ) : null}
      </Inline>
    </label>
  );
}
