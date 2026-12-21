import type { CoordinationQuery } from './queries.ts';

export type StreamReservations = {
  /**
   * Replaces the tab's reservation, or reserves a new stream if the account
   * holds fewer than `limit` live streams across all processes.
   */
  reserveStream(
    id: string,
    accountId: string,
    tabId: string | null,
    ttlMs: number,
    limit: number,
  ): Promise<boolean>;
  /** Moves the expiry of a reservation, and answers false when it is gone. */
  renewStream(id: string, ttlMs: number): Promise<boolean>;
  /** Ends a reservation. Ending one that is gone does nothing. */
  releaseStream(id: string): Promise<void>;
  /** Deletes the reservations that expired, and answers how many. */
  pruneStreams(): Promise<number>;
};

/** The reservations of the open notice streams (record 0129). */
export function streamReservations(
  query: CoordinationQuery,
): StreamReservations {
  return {
    async reserveStream(id, accountId, tabId, ttlMs, limit) {
      const result = await query<{ reserved: boolean }>(
        'select notesapp_reserve_stream($1, $2, $3, $4, $5) as reserved',
        [id, accountId, tabId, Math.max(1, Math.round(ttlMs)), limit],
      );
      return result.rows[0]?.reserved === true;
    },

    async renewStream(id, ttlMs) {
      const result = await query<{ renewed: boolean }>(
        'select notesapp_renew_stream($1, $2) as renewed',
        [id, Math.max(1, Math.round(ttlMs))],
      );
      return result.rows[0]?.renewed === true;
    },

    async releaseStream(id) {
      await query('select notesapp_release_stream($1)', [id]);
    },

    async pruneStreams() {
      const result = await query<{ removed: number }>(
        'select notesapp_prune_streams() as removed',
      );
      return result.rows[0]?.removed ?? 0;
    },
  };
}
