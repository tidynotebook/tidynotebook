import type { CoordinationQuery } from './queries.ts';

/** The messages that the mail service accepted, by day and month in UTC. */
export type MailCount = {
  readonly day: number;
  readonly month: number;
};

export type MailCounter = {
  /** Counts one accepted message and answers the counts with it. */
  countMail(): Promise<MailCount>;
  /** Answers the counts without a new message. */
  mailSent(): Promise<MailCount>;
};

function countOf(
  rows: readonly { day_sent: number; month_sent: number }[],
): MailCount {
  const row = rows[0];
  return { day: row?.day_sent ?? 0, month: row?.month_sent ?? 0 };
}

/** The count of the messages of the installation, for its mail quota. */
export function mailCounter(query: CoordinationQuery): MailCounter {
  return {
    async countMail() {
      const { rows } = await query(
        'select day_sent, month_sent from notesapp_count_mail() /* not null: day_sent, month_sent */',
        [],
      );
      return countOf(rows);
    },

    async mailSent() {
      const { rows } = await query(
        'select day_sent, month_sent from notesapp_mail_sent() /* not null: day_sent, month_sent */',
        [],
      );
      return countOf(rows);
    },
  };
}
