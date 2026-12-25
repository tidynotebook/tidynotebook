/** The units of a byte count, each 1024 times the one before. */
const byteUnits = ['bytes', 'KB', 'MB', 'GB', 'TB'] as const;

/**
 * A byte count in words, such as `512 bytes` or `1.5 GB`.
 *
 * Each unit is 1000 times the one before, as the plan limits define.
 * One decimal under ten of a unit and none above keeps the text short.
 */
export function formatBytes(bytes: number, showFraction = false): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < byteUnits.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const shown =
    unit === 0 || (!showFraction && value >= 10)
      ? Math.round(value)
      : Math.round(value * 10) / 10;
  if (shown >= 1000 && unit < byteUnits.length - 1)
    return `1 ${byteUnits[unit + 1] ?? 'bytes'}`;
  if (unit === 0) return shown === 1 ? '1 byte' : `${String(shown)} bytes`;
  return `${String(shown)} ${byteUnits[unit] ?? 'bytes'}`;
}

/**
 * The storage line of an account, such as `1.2 MB of 5 GB used`.
 *
 * An account cached by an earlier release knows no limit, and the line is
 * then empty rather than wrong.
 */
export function storageLine(storage: {
  readonly usedBytes: number;
  readonly limitBytes: number;
}): string {
  if (storage.limitBytes <= 0) return '';
  return `${formatBytes(storage.usedBytes)} of ${formatBytes(storage.limitBytes)} used`;
}
