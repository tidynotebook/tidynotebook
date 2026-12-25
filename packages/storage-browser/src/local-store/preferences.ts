/**
 * The preferences area of the local store: the single sync worker lease and the
 * dates of the notes.
 */
import { createLeaseSlice } from './lease.ts';
import { createListedDatesSlice } from './listed-dates.ts';
import type { LocalStoreContext } from './shared.ts';

export const createPreferencesSlice = (ctx: LocalStoreContext) => ({
  ...createLeaseSlice(ctx),
  ...createListedDatesSlice(ctx),
});
