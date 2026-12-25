/**
 * The preferences area of the local store.
 *
 * It stores the small settings that survive a reload: attachment pins and
 * history pins. The single sync worker lease joins it from `lease.ts`, and the
 * dates of the notes from `listed-dates.ts`.
 */
import type { LocalStore } from '@tidynotebook/sync';
import { guard } from '../database.ts';
import { createLeaseSlice, type LeaseSlice } from './lease.ts';
import { createListedDatesSlice } from './listed-dates.ts';
import type { LocalStoreContext } from './shared.ts';

type PreferencesSlice = LeaseSlice &
  Pick<
    LocalStore,
    | 'setAttachmentPinned'
    | 'isAttachmentPinned'
    | 'setHistoryPinned'
    | 'isHistoryPinned'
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
  };
}
