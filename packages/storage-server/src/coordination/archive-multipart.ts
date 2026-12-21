import { importIntakeFromKey } from '../object-store/keys.ts';
import type {
  MultipartCursor,
  MultipartSession,
} from '../object-store/port.ts';
import type { ArchiveCleanupDeadline, CoordinationQuery } from './queries.ts';

type MultipartScan = {
  readonly scope: string;
  readonly version: string;
  readonly keyMarker: string | null;
  readonly uploadIdMarker: string | null;
  readonly clientOrder: boolean;
};

export type ArchiveMultipartQueue = {
  read(
    key: string,
    deadline: ArchiveCleanupDeadline,
  ): Promise<readonly (MultipartSession & { readonly ready: boolean })[]>;
  defer(
    session: MultipartSession,
    delayMs: number,
    deadline: ArchiveCleanupDeadline,
  ): Promise<void>;
  due(
    workspaceId: string | undefined,
    deadline: ArchiveCleanupDeadline,
  ): Promise<readonly MultipartSession[]>;
  recordAttempt(
    session: MultipartSession,
    deadline: ArchiveCleanupDeadline,
  ): Promise<void>;
  finish(
    session: MultipartSession,
    deadline: ArchiveCleanupDeadline,
  ): Promise<void>;
  nextScan(
    workspaceId: string | undefined,
    deadline: ArchiveCleanupDeadline,
  ): Promise<MultipartScan | undefined>;
  savePage(
    scan: MultipartScan,
    sessions: readonly MultipartSession[],
    next: MultipartCursor | null,
    delayMs: number,
    deadline: ArchiveCleanupDeadline,
  ): Promise<void>;
};

/** The multipart sessions of the object store that wait for their cleanup. */
export function archiveMultipartQueue(
  query: CoordinationQuery,
): ArchiveMultipartQueue {
  return {
    async read(key, deadline) {
      const { rows } = await query<MultipartSession & { ready: boolean }>(
        `select object_key as key, session_id as "sessionId", not_before <= clock_timestamp() as ready
           from archive_multipart_retries where object_key = $1 order by not_before limit 32`,
        [key],
        deadline,
      );
      return rows;
    },
    async defer({ key, sessionId }, delayMs, deadline) {
      const intake = importIntakeFromKey(key);
      if (intake === null) return;
      await query(
        'select public.notesapp_defer_archive_multipart($1, $2, $3, $4)',
        [key, sessionId, intake.workspaceId, delayMs],
        deadline,
      );
    },
    async due(workspaceId, deadline) {
      const { rows } = await query<MultipartSession>(
        `select object_key as key, session_id as "sessionId" from archive_multipart_retries
           where not_before <= clock_timestamp() and ($1::uuid is null or workspace_id = $1)
           order by last_attempt_at nulls first, not_before, object_key, session_id limit 32`,
        [workspaceId ?? null],
        deadline,
      );
      return rows;
    },
    async recordAttempt({ key, sessionId }, deadline) {
      await query(
        'select public.notesapp_attempt_archive_multipart($1, $2)',
        [key, sessionId],
        deadline,
      );
    },
    async finish({ key, sessionId }, deadline) {
      const intake = importIntakeFromKey(key);
      if (intake === null) return;
      await query(
        'select public.notesapp_finish_archive_multipart($1, $2, $3, $4, $5)',
        [key, sessionId, intake.workspaceId, intake.accountId, intake.importId],
        deadline,
      );
    },
    async nextScan(workspaceId, deadline) {
      const { rows } = await query<MultipartScan>(
        `select scope, version::text, key_marker as "keyMarker", upload_id_marker as "uploadIdMarker", client_order as "clientOrder"
           from archive_multipart_scans where ready_at <= clock_timestamp() and ($1::text is null or scope = $1)
           order by ready_at, scope limit 1`,
        [workspaceId ?? null],
        deadline,
      );
      return rows[0];
    },
    async savePage(scan, sessions, next, delayMs, deadline) {
      const candidates = sessions.flatMap((session) => {
        const intake = importIntakeFromKey(session.key);
        return intake &&
          (scan.scope === 'all' || scan.scope === intake.workspaceId)
          ? [{ ...session, ...intake }]
          : [];
      });
      await query(
        'select public.notesapp_save_archive_multipart_page($1, $2, $3, $4, $5, $6, $7)',
        [
          scan.scope,
          scan.version,
          next?.keyMarker ?? null,
          next?.uploadIdMarker ?? null,
          next?.clientOrder === true,
          JSON.stringify(candidates),
          delayMs,
        ],
        deadline,
      );
    },
  };
}
