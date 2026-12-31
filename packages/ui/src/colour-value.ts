/** The colour numbers behind the colour picker, with no screen in them. */
import { parseHexColor } from './theme.ts';

/** Hue from 0 to 360, saturation and brightness from 0 to 100. */
export type Hsv = {
  readonly hue: number;
  readonly saturation: number;
  readonly brightness: number;
};

/** A typed or pasted colour as `#rrggbb`, or `null` when it is not one. */
export function readColour(text: string): string | null {
  const digits = /^#?((?:[0-9a-f]{3}){1,2})$/.exec(text.trim().toLowerCase());
  const [, value] = digits ?? [];
  if (value === undefined) return null;
  return `#${value.length === 3 ? value.replace(/./g, '$&$&') : value}`;
}

/** The hue of three channels, or `null` for a grey. */
function hueOf(red: number, green: number, blue: number): number | null {
  const most = Math.max(red, green, blue);
  const range = most - Math.min(red, green, blue);
  if (range === 0) return null;
  const sector =
    most === red
      ? ((green - blue) / range + 6) % 6
      : most === green
        ? (blue - red) / range + 2
        : (red - green) / range + 4;
  return sector * 60;
}

/**
 * The numbers of a colour.
 *
 * A grey has no hue, and black has no saturation. They keep the ones of
 * `before`, so a drag through grey or black does not lose the hue.
 */
export function colourToHsv(colour: string, before?: Hsv): Hsv {
  const [red, green, blue] = parseHexColor(colour) ?? [0, 0, 0];
  const most = Math.max(red, green, blue);
  const least = Math.min(red, green, blue);
  return {
    hue: hueOf(red, green, blue) ?? before?.hue ?? 0,
    saturation:
      most === 0 ? (before?.saturation ?? 0) : ((most - least) / most) * 100,
    brightness: most * 100,
  };
}

/** The colour of the numbers, as `#rrggbb`. */
export function hsvToColour({ hue, saturation, brightness }: Hsv): string {
  const value = brightness / 100;
  const channel = (offset: number): string => {
    const sector = (offset + hue / 60) % 6;
    const share = Math.max(0, Math.min(sector, 4 - sector, 1));
    return Math.round(value * (1 - (saturation / 100) * share) * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

const hueNames = [
  'red',
  'orange',
  'yellow',
  'yellow green',
  'green',
  'sea green',
  'cyan',
  'sky blue',
  'blue',
  'violet',
  'magenta',
  'pink',
] as const;

/** The word for a hue, which a screen reader says with its number. */
export function hueName(hue: number): string {
  return hueNames[Math.round(hue / 30) % hueNames.length] ?? hueNames[0];
}
