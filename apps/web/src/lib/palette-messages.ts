/** What the palette says about its list, apart from the rows. */

/**
 * What the search of this device answered: `partial` when it lacks some notes
 * of the workspace, and `failed` when it could not search.
 */
export type DeviceState = 'ready' | 'partial' | 'failed';

/**
 * What the palette knows of the tasks. Storage that could not open gives no
 * task and reports no failure, so `storeFailed` decides first.
 */
export function taskStateOf(
  tasks: {
    readonly role: string | undefined;
    readonly loading: boolean;
    readonly failed: boolean;
  },
  storeFailed: boolean,
): 'ready' | 'loading' | 'failed' {
  if (tasks.role === undefined) return 'ready';
  if (tasks.failed || storeFailed) return 'failed';
  return tasks.loading ? 'loading' : 'ready';
}

/** What the message over the list reads. */
export type ListFacts = {
  /** What is wrong with a filter that does not count, or `null`. */
  readonly openFilter: string | null;
  /** True when only the notes of this device can answer. */
  readonly onDevice: boolean;
  readonly device: DeviceState;
  /** True when the server can have more notes than it gave. */
  readonly more: boolean;
};

/** Says why the list can be wrong or short, or nothing. */
export function listMessage({
  openFilter,
  onDevice,
  device,
  more,
}: ListFacts): string {
  if (openFilter !== null) return openFilter;
  if (onDevice && device === 'failed')
    return 'This device could not search its notes.';
  if (onDevice && device === 'partial')
    return 'Some notes are not on this device yet, so they do not show here.';
  // A device that holds every note does not need the rest of the server.
  if (more && device !== 'ready')
    return 'There can be more notes. Add a word to find them.';
  return '';
}

/** What the end of a list with no note and no task says, or nothing. */
export function emptyMessage({
  typed,
  rows,
  filterHint,
  message,
}: {
  readonly typed: boolean;
  readonly rows: readonly { readonly kind: string }[];
  readonly filterHint: string | null;
  /** The answer of `listMessage`. */
  readonly message: string;
}): string {
  if (rows.length === 0 && message !== '') return '';
  if (filterHint !== null && rows.length === 0) return filterHint;
  if (!typed)
    return rows.length === 0 ? 'No notes or actions are available.' : '';
  return rows.some((row) => row.kind !== 'action')
    ? ''
    : 'No notes or tasks match.';
}

/** What the palette says about its search, under the list. */
export function searchStatus({
  typed,
  searching,
  offline,
  deviceOnly,
  tasksFailed,
}: {
  readonly typed: boolean;
  readonly searching: boolean;
  readonly offline: boolean;
  readonly deviceOnly: boolean;
  readonly tasksFailed: boolean;
}): string {
  if (searching) return 'Searching...';
  if (!typed) return '';
  if (offline) return 'Offline. Results from this device.';
  if (deviceOnly) return 'Results from this device.';
  return tasksFailed ? 'Tasks could not be read from this device.' : '';
}
