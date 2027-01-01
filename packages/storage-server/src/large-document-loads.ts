/**
 * Tells one observer of the documents that need much work to load, so an
 * operator can see that a note holds an unusual history. It gives the
 * identifier and the work, and never a text or a path.
 */
export type LargeDocumentLoad = {
  readonly fileId: string;
  readonly work: number;
};

/** One document is told again after this time. */
const againMs = 60 * 60_000;

/** The documents to remember. Past this number the oldest one is forgotten. */
const mostRemembered = 1_000;

let report: ((load: LargeDocumentLoad) => void) | null = null;
const told = new Map<string, number>();

/** Sets the one observer, or `null` for none. */
export function setLargeDocumentObserver(
  observer: ((load: LargeDocumentLoad) => void) | null,
): void {
  report = observer;
  told.clear();
}

export function tellLargeLoad(load: LargeDocumentLoad, now: number): void {
  if (report === null) return;
  const last = told.get(load.fileId);
  if (last !== undefined && now - last < againMs) return;
  told.delete(load.fileId);
  told.set(load.fileId, now);
  const [oldest] = told.keys();
  if (told.size > mostRemembered && oldest !== undefined) told.delete(oldest);
  report(load);
}
