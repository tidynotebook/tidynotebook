/**
 * The preferences area of the local store.
 *
 * It stores the small settings that survive a reload: attachment pins,
 * history pins, and the account-wide sign-out marker that reconnect reads
 * first. The single sync worker lease joins it from `lease.ts`, and the dates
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
    | 'setAttachmentPinned'
    | 'isAttachmentPinned'
    | 'setHistoryPinned'
    | 'isHistoryPinned'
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

    setAttachmentPinned(
      accountId: string,
      workspaceId: string,
      digest: string,
      pinned: boolean,
    ): Promise<void> {
      return guard('pinning an attachment', () =>
        db.transaction('rw', tables.preferences, async () => {
          const name = `pin-attachment:${digest}`;
          const key: [string, string, string, string] = [
            serverOrigin,
            accountId,
            workspaceId,
            name,
          ];
          if (pinned)
            await tables.preferences.put({
              serverOrigin,
              accountId,
              workspaceId,
              name,
              value: '1',
            });
          else await tables.preferences.delete(key);
        }),
      );
    },

    isAttachmentPinned(
      accountId: string,
      workspaceId: string,
      digest: string,
    ): Promise<boolean> {
      return guard('reading an attachment pin', () =>
        db.transaction('r', tables.preferences, async () => {
          const stored: unknown = await tables.preferences.get([
            serverOrigin,
            accountId,
            workspaceId,
            `pin-attachment:${digest}`,
          ]);
          return stored !== undefined;
        }),
      );
    },

    setHistoryPinned(
      accountId: string,
      workspaceId: string,
      revisionId: string,
      pinned: boolean,
    ): Promise<void> {
      return guard('pinning a historic revision', () =>
        db.transaction('rw', tables.preferences, async () => {
          const name = `pin-history:${revisionId}`;
          const key: [string, string, string, string] = [
            serverOrigin,
            accountId,
            workspaceId,
            name,
          ];
          if (pinned)
            await tables.preferences.put({
              serverOrigin,
              accountId,
              workspaceId,
              name,
              value: '1',
            });
          else await tables.preferences.delete(key);
        }),
      );
    },

    isHistoryPinned(
      accountId: string,
      workspaceId: string,
      revisionId: string,
    ): Promise<boolean> {
      return guard('reading a history pin', () =>
        db.transaction('r', tables.preferences, async () => {
          const stored: unknown = await tables.preferences.get([
            serverOrigin,
            accountId,
            workspaceId,
            `pin-history:${revisionId}`,
          ]);
          return stored !== undefined;
        }),
      );
    },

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
