/** The real fill percentage, clamped to the track. */
export function meterFillPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || value < 0 || !Number.isFinite(max) || max <= 0)
    throw new RangeError(
      'A meter needs a nonnegative value and a positive maximum.',
    );
  return Math.min(value / max, 1) * 100;
}

/** Whether use is near the limit but has not reached it. */
export function meterAlmostFull(value: number, max: number): boolean {
  return value / max >= 0.9 && value < max;
}

/** The one recipe of a static meter, including its limit state. */
export function meterClassNames(
  value: number,
  max: number,
  kind: 'capacity' | 'progress' = 'capacity',
): {
  readonly text: string;
  readonly settingsValue: string;
  readonly track: string;
  readonly fill: string;
} {
  const reached = kind === 'capacity' && value >= max;
  return {
    text: `text-secondary ${reached ? 'text-danger' : 'text-muted'}`,
    settingsValue: `text-body ${reached ? 'text-danger' : 'text-muted'}`,
    track: 'h-1.5 w-full overflow-hidden rounded-sm bg-hover',
    fill: `block h-1.5 w-full rounded-sm ${reached ? 'fill-danger-fill' : 'fill-accent-fill'}`,
  };
}
