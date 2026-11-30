import { parseCalendarDate } from '../dates/calendar.ts';

export function isOccurrenceId(value: string): boolean {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export async function followingOccurrenceId(
  previous: string,
  date: string,
): Promise<string> {
  if (!isOccurrenceId(previous) || !parseCalendarDate(date))
    throw new RangeError('Invalid occurrence identity or date.');
  const name = new TextEncoder().encode(date);
  const bytes = new Uint8Array(16 + name.length);
  const hex = previous.replaceAll('-', '');
  for (let i = 0; i < 16; i++)
    bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  bytes.set(name, 16);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
  digest[6] = ((digest[6] ?? 0) & 15) | 0x50;
  digest[8] = ((digest[8] ?? 0) & 63) | 0x80;
  const value = Array.from(digest.subarray(0, 16), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return [
    value.slice(0, 8),
    value.slice(8, 12),
    value.slice(12, 16),
    value.slice(16, 20),
    value.slice(20),
  ].join('-');
}
