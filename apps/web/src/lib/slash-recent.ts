/** The last choices of the slash menu, which this device keeps. */

/** The browser settings key of the choices. */
export const slashRecentStorageKey = 'notesapp.slash-recent';

const kept = 8;

/** The ids of a stored list, or none when it does not parse. */
export function parseSlashRecent(stored: string | null): readonly string[] {
  if (stored === null) return [];
  return stored.split(',').filter((id) => /^[a-z0-9+#-]{1,40}$/.test(id));
}

/** The stored list after one more choice, the newest first. */
export function withSlashChoice(stored: string | null, id: string): string {
  const others = parseSlashRecent(stored).filter((other) => other !== id);
  return [id, ...others].slice(0, kept).join(',');
}
