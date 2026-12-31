import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Checkbox } from './choice-controls.tsx';
import { colourDrag } from './colour-drag.ts';
import {
  colourToHsv,
  hsvToColour,
  hueName,
  readColour,
  type Hsv,
} from './colour-value.ts';
import { fieldClassName } from './control-classes.ts';
import { FieldNote } from './field-note.tsx';
import { inputSettings } from './input-focus.ts';
import { Inline, Stack } from './primitives.tsx';

const largeStep = 10;

/** Writes the values that no class can hold, such as the place of a thumb. */
function usePaint<Element extends HTMLElement>(
  values: Readonly<Record<string, string>>,
): RefObject<Element | null> {
  const element = useRef<Element>(null);
  useLayoutEffect(() => {
    for (const [name, value] of Object.entries(values))
      element.current?.style.setProperty(name, value);
  });
  return element;
}

function Thumb({
  colour,
  x,
  y = 50,
}: {
  readonly colour: string;
  /** The place in the area, from 0 to 100. */
  readonly x: number;
  readonly y?: number;
}): ReactNode {
  const paint = usePaint<HTMLSpanElement>({
    '--picker-colour': colour,
    left: `${String(x)}%`,
    top: `${String(y)}%`,
  });
  return (
    <span
      ref={paint}
      aria-hidden="true"
      className="absolute size-5 -translate-1/2 rounded-full border-2 border-picker-light bg-picker-own ring-1 ring-picker-dark/40 forced-colors:forced-color-adjust-none coarse:size-6"
    />
  );
}

/** A native slider with no picture, for the keyboard and a screen reader. */
function HiddenSlider({
  label,
  value,
  text,
  maximum = 100,
  className = 'inset-0',
  ...props
}: {
  readonly label: string;
  readonly value: number;
  /** What a screen reader says for the value. */
  readonly text: string;
  readonly maximum?: number;
  readonly className?: string;
  readonly tabIndex?: number;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onChange: (value: number) => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
}): ReactNode {
  const { inputRef, onChange, onKeyDown, tabIndex } = props;
  return (
    <input
      ref={inputRef}
      type="range"
      min={0}
      max={maximum}
      value={Math.round(value)}
      aria-label={label}
      aria-valuetext={text}
      tabIndex={tabIndex}
      className={`pointer-events-none absolute appearance-none opacity-0 ${className}`}
      onChange={(event) => onChange(event.target.valueAsNumber)}
      onKeyDown={onKeyDown}
    />
  );
}

/** The step of a key on one line, or `null` for a key that is not a step. */
function stepOf(event: KeyboardEvent, less: string, more: string) {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  const size = event.shiftKey ? largeStep : 1;
  if (event.key === less) return -size;
  return event.key === more ? size : null;
}

const within = (value: number, maximum: number): number =>
  Math.min(maximum, Math.max(0, value));

/** Saturation from left to right, and brightness from bottom to top. */
function ShadeArea({
  hsv,
  onChange,
}: {
  readonly hsv: Hsv;
  readonly onChange: (next: Hsv) => void;
}): ReactNode {
  const paint = usePaint<HTMLDivElement>({
    '--picker-hue': hsvToColour({ ...hsv, saturation: 100, brightness: 100 }),
  });
  const saturation = useRef<HTMLInputElement>(null);
  const brightness = useRef<HTMLInputElement>(null);
  const [vertical, setVertical] = useState(false);
  const step = (line: 'saturation' | 'brightness', by: number): void => {
    // The slider that moves has the focus, so a screen reader says its value.
    const input = line === 'saturation' ? saturation : brightness;
    setVertical(line === 'brightness');
    input.current?.focus({ preventScroll: true });
    onChange({ ...hsv, [line]: within(Math.round(hsv[line]) + by, 100) });
  };
  const press = (event: KeyboardEvent): void => {
    const across = stepOf(event, 'ArrowLeft', 'ArrowRight');
    const up = stepOf(event, 'ArrowDown', 'ArrowUp');
    const page = stepOf(event, 'PageDown', 'PageUp');
    const end = stepOf(event, 'Home', 'End');
    if (across !== null) step('saturation', across);
    else if (up !== null) step('brightness', up);
    else if (page !== null) step('brightness', Math.sign(page) * largeStep);
    else if (end !== null) step('saturation', Math.sign(end) * 100);
    else return;
    event.preventDefault();
  };
  return (
    <div
      ref={paint}
      role="group"
      aria-label="Saturation and brightness"
      className="relative h-40 cursor-crosshair touch-none rounded-md bg-picker-hue has-focus-visible:focus-outline forced-colors:forced-color-adjust-none"
      {...colourDrag(
        (x, y) =>
          onChange({ ...hsv, saturation: x * 100, brightness: 100 - y * 100 }),
        () =>
          (vertical ? brightness : saturation).current?.focus({
            preventScroll: true,
          }),
      )}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-md bg-linear-to-r/srgb from-picker-light to-transparent"
      />
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-md border border-edge-line bg-linear-to-t/srgb from-picker-dark to-transparent bg-origin-border"
      />
      <HiddenSlider
        label="Saturation"
        inputRef={saturation}
        value={hsv.saturation}
        text={`${String(Math.round(hsv.saturation))}%`}
        tabIndex={vertical ? -1 : 0}
        className="inset-x-0 top-0 h-1/2"
        onChange={(next) => onChange({ ...hsv, saturation: next })}
        onKeyDown={press}
      />
      <HiddenSlider
        label="Brightness"
        inputRef={brightness}
        value={hsv.brightness}
        text={`${String(Math.round(hsv.brightness))}%`}
        tabIndex={vertical ? 0 : -1}
        className="inset-x-0 bottom-0 h-1/2"
        onChange={(next) => onChange({ ...hsv, brightness: next })}
        onKeyDown={press}
      />
      <Thumb
        colour={hsvToColour(hsv)}
        x={hsv.saturation}
        y={100 - hsv.brightness}
      />
    </div>
  );
}

function HueSlider({
  hsv,
  onChange,
}: {
  readonly hsv: Hsv;
  readonly onChange: (next: Hsv) => void;
}): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const press = (event: KeyboardEvent): void => {
    const step =
      stepOf(event, 'ArrowLeft', 'ArrowRight') ??
      stepOf(event, 'ArrowDown', 'ArrowUp');
    const page = stepOf(event, 'PageDown', 'PageUp');
    const end = stepOf(event, 'Home', 'End');
    const by =
      step ??
      (page === null ? null : Math.sign(page) * largeStep) ??
      (end === null ? null : Math.sign(end) * 360);
    if (by === null) return;
    event.preventDefault();
    onChange({ ...hsv, hue: within(Math.round(hsv.hue) + by, 360) });
  };
  return (
    <div
      className="relative flex h-5 cursor-pointer touch-none items-center rounded-full has-focus-visible:focus-outline coarse:h-touch-target"
      {...colourDrag(
        (x) => onChange({ ...hsv, hue: x * 360 }),
        () => input.current?.focus({ preventScroll: true }),
        track,
      )}
    >
      <span
        aria-hidden="true"
        className="h-3 w-full rounded-full bg-hue-spectrum forced-colors:forced-color-adjust-none"
      />
      <HiddenSlider
        label="Hue"
        inputRef={input}
        value={hsv.hue}
        maximum={360}
        text={`${String(Math.round(hsv.hue))} degrees, ${hueName(hsv.hue)}`}
        onChange={(hue) => onChange({ ...hsv, hue })}
        onKeyDown={press}
      />
      <div
        ref={track}
        className="absolute inset-x-2 inset-y-0 coarse:inset-x-3"
      >
        <Thumb
          colour={hsvToColour({ ...hsv, saturation: 100, brightness: 100 })}
          x={(hsv.hue / 360) * 100}
        />
      </div>
    </div>
  );
}

/**
 * Any colour: its hex value, an area for its shade and a slider for its hue.
 *
 * The preview stands above the area, where the hand of a person who drags does
 * not cover it. The picker belongs in a `FieldGroup` that names the colour. It
 * reports each change at once, and the form that holds it saves the last one.
 * A value that is not a colour stays in the field and stops the submit.
 */
export function ColourPicker({
  id,
  value,
  onChange,
  preview,
  automatic,
  onAutomatic,
}: {
  readonly id: string;
  /** The colour as `#rrggbb`, also while it is the automatic one. */
  readonly value: string;
  readonly onChange: (colour: string) => void;
  /** What gets the colour, beside its hex value. */
  readonly preview?: ReactNode;
  readonly automatic: boolean;
  readonly onAutomatic: (automatic: boolean) => void;
}): ReactNode {
  const colour = readColour(value) ?? hsvToColour(colourToHsv(value));
  const [hsv, setHsv] = useState(() => colourToHsv(colour));
  if (hsvToColour(hsv) !== colour) setHsv(colourToHsv(colour, hsv));
  const [typed, setTyped] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const wrong = typed !== null && readColour(typed) === null;
  const error =
    wrong && refused ? 'Use 3 or 6 digits. A digit is 0 to 9 or a to f.' : '';
  const move = (next: Hsv): void => {
    setTyped(null);
    setHsv(next);
    onChange(hsvToColour(next));
  };
  return (
    <Stack gap={3}>
      <Stack gap={1}>
        <Inline gap={3}>
          {preview}
          <input
            {...inputSettings('exact')}
            id={id}
            aria-label="Hex value"
            className={`${fieldClassName({ invalid: error !== '' })} min-w-0 flex-1`}
            required
            pattern="\s*#?(?:[0-9a-fA-F]{3}){1,2}\s*"
            value={typed ?? colour}
            aria-invalid={error !== ''}
            aria-describedby={`${id}-${error === '' ? 'hint' : 'error'}`}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              const text = event.target.value;
              const read = readColour(text);
              setTyped(text);
              setRefused(false);
              if (read !== null) onChange(read);
            }}
            onInvalid={() => setRefused(true)}
            onBlur={() => {
              setRefused(wrong);
              if (!wrong) setTyped(null);
            }}
          />
          <Checkbox
            id={`${id}-automatic`}
            label="Automatic"
            checked={automatic}
            onChange={(next) => {
              setTyped(null);
              onAutomatic(next);
            }}
          />
        </Inline>
        <FieldNote
          id={id}
          hint="A hex value with 3 or 6 digits."
          error={error}
          canFail
        />
      </Stack>
      <ShadeArea hsv={hsv} onChange={move} />
      <HueSlider hsv={hsv} onChange={move} />
    </Stack>
  );
}
