/** What the search page says about its list. */
import type { DeviceState } from './palette-messages.ts';

/** What a person must know when the list can lack a note or a place. */
export function searchNotice({
  openFilter,
  device,
  server,
  more,
}: {
  /** What is wrong with a filter that does not count, or `null`. */
  readonly openFilter: string | null;
  readonly device: DeviceState;
  /** True when the server answered for the notes that this device lacks. */
  readonly server: boolean;
  /** True when the server can have more notes than it gave. */
  readonly more: boolean;
}): string {
  if (openFilter !== null) return openFilter;
  if (device === 'ready') return '';
  const fault =
    device === 'failed'
      ? 'This device could not search its notes.'
      : 'Some notes are not on this device yet.';
  if (!server)
    return device === 'failed' ? fault : `${fault} They do not show here.`;
  const rest = more ? ' There can be more notes.' : '';
  return `${fault} The server shows one place for each of them.${rest}`;
}

/** The button that shows the places of a note that are still hidden. */
export function morePlaces(count: number): string {
  return count === 1 ? 'Show 1 more place' : `Show ${count} more places`;
}
