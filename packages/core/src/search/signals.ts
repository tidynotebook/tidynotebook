/** What a device knows of the use of a note, apart from its words. */
export type NoteSignals = {
  /** The time of the last change, in milliseconds, or `null`. */
  readonly changedAt: number | null;
  /** The time of the last open on this device, or `null`. */
  readonly openedAt: number | null;
  /** How often this device opened the note. */
  readonly opens: number;
};

const day = 86_400_000;

/** One half after each `halfLife` days. */
function freshness(at: number | null, now: number, halfLife: number): number {
  if (at === null || !Number.isFinite(at)) return 0;
  return 2 ** (-Math.max(0, now - at) / (halfLife * day));
}

/**
 * The factor of a score for a note that a person used lately or often.
 *
 * It is small on purpose: it decides between notes that match alike, and it
 * never brings a weak match over a strong one.
 */
export function signalBoost(
  signals: NoteSignals | undefined,
  now: number,
): number {
  if (signals === undefined) return 1;
  return (
    1 +
    0.12 * freshness(signals.changedAt, now, 45) +
    0.12 * freshness(signals.openedAt, now, 10) +
    0.08 * Math.min(1, signals.opens / 12)
  );
}
