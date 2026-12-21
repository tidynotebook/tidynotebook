import {
  OperationalError,
  reportedLinkStates,
  reportReasons,
  type InstallationTransaction,
  type LinkReportRecord,
} from '@tidynotebook/core';
import type pg from 'pg';
import { assertUuid, isoOf } from './stored-values.ts';

/** Narrows the stored reason and link state of a report. */
function asReportFacts(
  reason: string,
  linkState: string,
): Pick<LinkReportRecord, 'reason' | 'linkState'> {
  const knownReason = reportReasons.find((known) => known === reason);
  const knownState = reportedLinkStates.find((known) => known === linkState);
  if (knownReason === undefined || knownState === undefined)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: a report row holds an unknown reason or link state.',
    );
  return { reason: knownReason, linkState: knownState };
}

/** The reports of published links, for an administrator. */
export function installationReports(
  client: pg.PoolClient,
): Pick<InstallationTransaction, 'reports' | 'dismissReport' | 'takeDown'> {
  return {
    async reports(): Promise<readonly LinkReportRecord[]> {
      const rows = await client.query<{
        report_id: string;
        publication_id: string;
        reason: string;
        note: string | null;
        sealed_address: string | null;
        link_state: string;
        created_at: Date;
      }>('select * from notesapp_list_reports()');
      return rows.rows.map((row) => ({
        reportId: row.report_id,
        publicationId: row.publication_id,
        ...asReportFacts(row.reason, row.link_state),
        note: row.note,
        sealedAddress: row.sealed_address,
        createdAt: isoOf(row.created_at),
      }));
    },

    async dismissReport(reportId: string): Promise<boolean> {
      assertUuid(reportId, 'the report');
      const rows = await client.query<{ closed: boolean }>(
        'select notesapp_dismiss_report($1) as closed',
        [reportId],
      );
      return rows.rows[0]?.closed ?? false;
    },

    async takeDown(reportId: string): Promise<boolean> {
      assertUuid(reportId, 'the report');
      const rows = await client.query<{ taken: boolean }>(
        'select notesapp_take_down_publication($1) as taken',
        [reportId],
      );
      return rows.rows[0]?.taken ?? false;
    },
  };
}
