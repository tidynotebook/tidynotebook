/**
 * The preferences area of the local store.
 *
 * It stores the account-wide sign-out marker that reconnect reads first. The
 * single sync worker lease joins it from `lease.ts`, and the dates
 * of the notes from `listed-dates.ts`.
 */
import { accountWide, type LocalStore } from '@tidynotebook/sync';
import { guard } from '../database.ts';
import { createLeaseSlice, type LeaseSlice } from './lease.ts';
import { createListedDatesSlice } from './listed-dates.ts';
import { signOutMarkerName, type LocalStoreContext } from './shared.ts';

type PreferencesSlice = LeaseSlice &
  Pick<
    LocalStore,
    | 'setSignOutMarker'
    | 'hasSignOutMarker'
    | 'clearSignOutMarker'
    | 'keepListedDates'
    | 'readListedDates'
  >;

export function createPreferencesSlice(
  ctx: LocalStoreContext,
): PreferencesSlice {
  const { serverOrigin, db, tables } = ctx;

  return {
    ...createLeaseSlice(ctx),
    ...createListedDatesSlice(ctx),

    setSignOutMarker(accountId: string): Promise<void> {
      return guard('recording the sign-out marker', () =>
        db.transaction('rw', tables.preferences, async () => {
          await tables.preferences.put({
            serverOrigin,
            accountId,
            workspaceId: accountWide,
            name: signOutMarkerName,
            value: 'signed-out',
          });
        }),
      );
    },

    hasSignOutMarker(accountId: string): Promise<boolean> {
      return guard('reading the sign-out marker', () =>
        db.transaction('r', tables.preferences, async () => {
          const stored: unknown = await tables.preferences.get([
            serverOrigin,
            accountId,
            accountWide,
            signOutMarkerName,
          ]);
          return stored !== undefined;
        }),
      );
    },

    clearSignOutMarker(accountId: string): Promise<void> {
      return guard('clearing the sign-out marker', () =>
        db.transaction('rw', tables.preferences, async () => {
          await tables.preferences.delete([
            serverOrigin,
            accountId,
            accountWide,
            signOutMarkerName,
          ]);
        }),
      );
    },
  };
}
