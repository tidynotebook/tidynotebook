/**
 * Failure diagnostics of the archive job tests (task T-139).
 *
 * The import and export tests fail on CI runners with 503 and refused
 * starts that do not occur on a fast machine. These helpers record each
 * release of an archive job reservation, and the job rows, the database
 * sessions and the server warnings at the moment of a failure, so that the
 * assertion message of one failed CI run names the cause. They change no
 * result and no assertion.
 */
import pg from 'pg';
import type { CoordinationHandle } from '@notesapp/storage-server';
import { LogRecorder } from './server.ts';

type Release = {
  readonly id: string;
  readonly ms: number;
  readonly stayed: boolean | 'unknown';
  readonly error?: string;
};

export type ArchiveDiagnostics = {
  /** Server log destination: warnings and errors land in the report. */
  readonly logStream: LogRecorder;
  /** Wraps a coordination handle so each job release is recorded. */
  readonly coordination: <
    T extends Pick<CoordinationHandle, 'releaseArchiveJob'>,
  >(
    handle: T,
  ) => T;
  /** A JSON report of the archive state, for an assertion message. */
  readonly report: (label: string, answer?: unknown) => Promise<string>;
  readonly close: () => Promise<void>;
};

export function archiveDiagnostics(migrationUrl: string): ArchiveDiagnostics {
  const admin = new pg.Pool({ connectionString: migrationUrl, max: 1 });
  const logStream = new LogRecorder();
  const releases: Release[] = [];
  const startedAt = performance.now();

  async function jobRowExists(id: string): Promise<boolean | 'unknown'> {
    try {
      const { rowCount } = await admin.query(
        'select 1 from archive_jobs where id = $1',
        [id],
      );
      return (rowCount ?? 0) > 0;
    } catch {
      return 'unknown';
    }
  }

  async function snapshot(text: string): Promise<unknown> {
    try {
      return (await admin.query(text)).rows;
    } catch (error) {
      return String(error);
    }
  }

  return {
    logStream,
    coordination: (handle) => ({
      ...handle,
      async releaseArchiveJob(id: string) {
        const releaseStart = performance.now();
        try {
          await handle.releaseArchiveJob(id);
          releases.push({
            id,
            ms: Math.round(performance.now() - releaseStart),
            stayed: await jobRowExists(id),
          });
        } catch (error) {
          releases.push({
            id,
            ms: Math.round(performance.now() - releaseStart),
            stayed: await jobRowExists(id),
            error: String(error),
          });
          throw error;
        }
      },
    }),
    async report(label, answer) {
      const warnings = logStream.lines
        .filter((line) => /"level":(?:[4-9]\d)/.test(line))
        .slice(-15)
        .map((line) => line.slice(0, 600));
      return JSON.stringify({
        label,
        atMs: Math.round(performance.now() - startedAt),
        answer,
        jobs: await snapshot(
          `select id, account_id, disk_bytes,
                  round(extract(epoch from expires_at - clock_timestamp()) * 1000) as expires_in_ms
           from archive_jobs`,
        ),
        sessions: await snapshot(
          `select pid, state, wait_event_type, wait_event,
                  round(extract(epoch from clock_timestamp() - coalesce(xact_start, query_start)) * 1000) as ms,
                  left(regexp_replace(query, '\\s+', ' ', 'g'), 160) as query
           from pg_stat_activity
           where datname = current_database() and pid <> pg_backend_pid()
             and state <> 'idle'`,
        ),
        releases: releases.slice(-8),
        warnings,
      });
    },
    close: () => admin.end(),
  };
}
