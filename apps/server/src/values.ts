/** Reads one property of an unknown value without asserting its shape. */
export function readProperty(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  return Object.fromEntries(Object.entries(value))[key];
}

/**
 * A copy of a JSON value with U+FFFD in place of each character that
 * PostgreSQL cannot store: the NUL character and half of a surrogate pair.
 * A program that cuts a text at a fixed length leaves such a half.
 */
export function storableText(value: unknown): unknown {
  if (typeof value === 'string')
    return value.toWellFormed().replaceAll('\0', '\uFFFD');
  if (Array.isArray(value)) return value.map(storableText);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, member]) => [key, storableText(member)]),
  );
}
