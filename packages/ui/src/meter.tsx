import type { ReactNode } from 'react';
import { Stack } from './primitives.tsx';
import { ListRow } from './layout.tsx';
import { useSettingsSurface } from './settings-surface.ts';
import {
  meterAlmostFull,
  meterFillPercent,
  meterClassNames,
} from './meter-classes.ts';

/** A named value against a maximum, with no state or callback. */
export function Meter({
  kind = 'capacity',
  id,
  label,
  value,
  max,
  text,
  trackOnly = false,
}: {
  readonly trackOnly?: boolean | undefined;
  readonly kind?: 'capacity' | 'progress' | undefined;
  readonly id?: string | undefined;
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly text: string;
}): ReactNode {
  const settings = useSettingsSurface();
  const classes = meterClassNames(value, max, kind);
  const percent = meterFillPercent(value, max);
  const words =
    kind === 'progress'
      ? text
      : value >= max
        ? `${text}. Limit reached`
        : meterAlmostFull(value, max)
          ? `${text}. Almost full`
          : text;
  const track = (
    <div
      className={classes.track}
      id={settings && !trackOnly ? undefined : id}
      role={kind === 'progress' ? 'progressbar' : 'meter'}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      aria-valuetext={words}
    >
      <svg
        className={classes.fill}
        aria-hidden="true"
        width="100%"
        height="100%"
      >
        <rect width={`${String(percent)}%`} height="100%" />
        {value > 0 ? <rect width="2" height="100%" /> : null}
      </svg>
    </div>
  );
  if (trackOnly) return track;
  if (settings)
    return (
      <ListRow
        as="div"
        id={id}
        // A long value takes a second line before it breaks a word of the label.
        className="grid-cols-list-row-value!"
        aria-label={label}
        label={<span className="wrap-break-word">{label}</span>}
        value={<span className={classes.settingsValue}>{words}</span>}
        details={track}
      />
    );
  return (
    <Stack gap={2}>
      <p className={classes.text}>{words}</p>
      {track}
    </Stack>
  );
}
