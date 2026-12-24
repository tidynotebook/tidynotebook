/** The single sync worker lease, the row that coordinates every tab. */
import type { LeaseState, LocalStore } from '@tidynotebook/sync';
import { guard } from '../database.ts';
import { validateLease } from '../migrations.ts';
import type { LocalStoreContext } from './shared.ts';

export type LeaseSlice = Pick<
  LocalStore,
  'acquireLease' | 'releaseLease' | 'readLeaseState'
>;

const leaseKey = 'worker';

export function createLeaseSlice(ctx: LocalStoreContext): LeaseSlice {
  const { db, tables, clock } = ctx;
  return {
    acquireLease(ownerId, expiresAt, options = {}): Promise<boolean> {
      const { provable = false, from } = options;
      return guard('acquiring the sync lease', () =>
        db.transaction('rw', tables.leases, async () => {
          const stored: unknown = await tables.leases.get(leaseKey);
          if (stored !== undefined) {
            const lease = validateLease(stored);
            // Another worker holds a live lease. An expired lease, one that
            // this owner already holds, or the one that the caller found
            // without its owner may be taken over or renewed.
            const isFound =
              lease.ownerId === from?.ownerId &&
              lease.expiresAt === from.expiresAt;
            if (
              lease.ownerId !== ownerId &&
              lease.expiresAt > clock() &&
              !isFound
            )
              return false;
          }
          await tables.leases.put({
            key: leaseKey,
            ownerId,
            expiresAt,
            provable,
          });
          return true;
        }),
      );
    },

    releaseLease(ownerId: string): Promise<void> {
      return guard('releasing the sync lease', () =>
        db.transaction('rw', tables.leases, async () => {
          const stored: unknown = await tables.leases.get(leaseKey);
          if (stored === undefined) return;
          // Releasing a lease that another worker took over does nothing.
          if (validateLease(stored).ownerId !== ownerId) return;
          await tables.leases.delete(leaseKey);
        }),
      );
    },

    readLeaseState(): Promise<LeaseState | null> {
      return guard('reading the sync lease', () =>
        db.transaction('r', tables.leases, async () => {
          const stored: unknown = await tables.leases.get(leaseKey);
          if (stored === undefined) return null;
          const lease = validateLease(stored);
          return {
            ownerId: lease.ownerId,
            expiresAt: lease.expiresAt,
            provable: lease.provable === true,
          };
        }),
      );
    },
  };
}
