/** What the search page says about its list. */
import type { DeviceState } from './palette-messages.ts';

/** What the server did for the notes that this device lacks. */
export type ServerState =
  | 'answered'
  /** It was asked, and gave no answer. */
  | 'failed'
  /** It was not asked. */
  | null;

/** What a person must know when the list can lack a note or a place. */
export function searchNotice({
  openFilter,
  device,
  server,
  more,
  total,
}: {
  /** What is wrong with a filter that does not count, or `null`. */
  readonly openFilter: string | null;
  readonly device: DeviceState;
  readonly server: ServerState;
  /** True when the server can have more notes than it gave. */
  readonly more: boolean;
  /** How many notes the list holds. */
  readonly total: number;
}): string {
  if (openFilter !== null) return openFilter;
  if (device === 'ready') return '';
  // The server holds each note that this device lacks, and none matches.
  if (server === 'answered' && total === 0 && device === 'partial') return '';
  const fault =
    device === 'failed'
      ? 'This device could not search its notes.'
      : 'Some notes are not on this device yet.';
  if (server === 'failed')
    return `${fault} The server did not answer, so notes can be missing here.`;
  if (server === null || total === 0)
    return device === 'failed' ? fault : `${fault} They do not show here.`;
  const rest = more ? ' There can be more notes.' : '';
  return `${fault} The server shows one place for each of them.${rest}`;
}

/** The button that shows the places of a note that are still hidden. */
export function morePlaces(count: number): string {
  return count === 1 ? 'Show 1 more place' : `Show ${count} more places`;
}
