import type { ReactNode } from 'react';
import { tileClassName } from './choice-tile-classes.ts';
import { focusOutline } from './control-classes.ts';
import { CheckIcon } from './icons.tsx';
import { Inline } from './primitives.tsx';
import type { Theme } from './theme.ts';
import { useThemeColours } from './use-theme-colours.ts';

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

/** A tile that shows the button colour of a theme beside the accent name. */
export function AccentTile({
  group,
  value,
  name,
  theme,
  chosen,
  onChoose,
}: {
  /** The name of the radio group. */
  readonly group: string;
  readonly value: string;
  readonly name: string;
  /** The theme with the accent on it. */
  readonly theme: Theme;
  readonly chosen: boolean;
  readonly onChoose: () => void;
}): ReactNode {
  const swatch = useThemeColours<HTMLSpanElement>(theme);
  return (
    <label
      className={`${tileClassName(chosen)} justify-center coarse:min-h-touch-target`}
    >
      <input
        className="sr-only"
        type="radio"
        name={group}
        value={value}
        checked={chosen}
        onChange={onChoose}
      />
      <Inline as="span" padY={2} padX={2} gap={2} align="center">
        <span
          ref={swatch}
          aria-hidden="true"
          className="size-4 shrink-0 rounded-full bg-accent-fill forced-colors:forced-color-adjust-none"
        />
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

/** The colour picker of the browser, in the size of a control. */
export function ColourInput({
  label,
  value,
  onChange,
}: {
  readonly label: string;
  /** Six hex digits after a `#`, which is the only form the browser reads. */
  readonly value: string;
  readonly onChange: (value: string) => void;
}): ReactNode {
  return (
    <input
      type="color"
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value.toLowerCase())}
      className={`h-8 w-12 cursor-pointer rounded-md border border-edge-line bg-card p-1 coarse:h-touch-target ${focusOutline}`}
    />
  );
}
