/** Reads one local settings value, for a start with no connection. */
export function readStored(key: string): string | null {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null || stored === '' ? null : stored;
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The live workspace stays usable when cache storage fails.
  }
}
