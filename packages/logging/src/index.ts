/** Browser-safe structured logging with one typed event catalog. */
import {
  logContextFields,
  parseLogContext,
  type LogContext,
} from './context.ts';
import { redactValue } from './redact.ts';

export {
  clientKinds,
  contextAttributes,
  logContextFields,
  logContextSchema,
  parseLogContext,
  routeGroups,
  type ClientKind,
  type LogContext,
  type LogContextField,
  type RouteGroup,
} from './context.ts';
export { redactText, redactValue, redactedMarker } from './redact.ts';

/** Levels that a sink can route to its transport. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** The name of one maintenance job. It is a metric label, so the set is closed. */
export type MaintenanceJob =
  | 'sync'
  | 'attachments'
  | 'objects'
  | 'publications'
  | 'attempts'
  | 'pending'
  | 'streams'
  | 'trials'
  | 'schedules'
  | 'planner'
  | 'sender'
  | 'removals'
  | 'oauth-clients'
  | 'usage'
  | 'workspace-erasure';

/** Fields accepted by each event. */
/** A cleanup step of an import that can fail after the import answered. */
export type ImportCleanupStep =
  | 'release_reservation'
  | 'storage_cleanup'
  | 'remove_unconfirmed_upload'
  | 'remove_object'
  | 'confirm_object_removal'
  | 'close_scratch_file'
  | 'remove_closed_import';

export type LogEventFields = {
  readonly 'http.request.completed': {
    readonly method: string;
    readonly url: string;
    readonly statusCode: number;
    readonly durationMs: number;
  };
  /** The operation is a context field of the record. */
  readonly 'http.request.failed': {
    readonly errorName: string;
  };
  readonly 'http.readiness.failed': {
    readonly check: string;
    readonly durationMs: number;
  };
  readonly 'http.response.rejected': {
    readonly statusCode: number;
    readonly mediaType: string;
    readonly reason: string;
  };
  readonly 'archive.backend_recovery': { readonly pending: number };
  readonly 'maintenance.failed': { readonly job: MaintenanceJob };
  /**
   * One run of a maintenance job stopped at a lock wait, and the next run
   * does the same work again, so nothing is lost.
   */
  readonly 'maintenance.retry': { readonly job: MaintenanceJob };
  /**
   * One database query failed. The record names the pool and the kind of
   * the fault, such as a statement timeout, and never the SQL text.
   */
  readonly 'database.query_failed': {
    readonly pool: string;
    readonly kind: string;
    /** The first keyword of the statement, such as `select` or `commit`. */
    readonly verb: string;
  };
  /**
   * One COMMIT succeeded but took longer than one second. The storage of
   * the database was slow to write.
   */
  readonly 'database.commit_slow': {
    readonly pool: string;
    readonly verb: string;
    readonly durationMs: number;
  };
  /**
   * One write outside a COMMIT, such as an INSERT or a call of a writing
   * database function, succeeded but took longer than one second.
   */
  readonly 'database.write_slow': {
    readonly pool: string;
    readonly verb: string;
    readonly durationMs: number;
  };
  /**
   * One checkout of a pooled connection failed after this wait. The cause
   * is a queue timeout, a connect timeout or a connect error.
   */
  readonly 'database.checkout_failed': {
    readonly pool: string;
    readonly waitMs: number;
    readonly cause: string;
  };
  /** One cleanup step of an import failed. The step is a closed name. */
  readonly 'import.cleanup_failed': { readonly step: ImportCleanupStep };
  /** One run of a maintenance job completed. It feeds the job metrics. */
  readonly 'maintenance.completed': {
    readonly job: MaintenanceJob;
    readonly durationMs: number;
  };
  /**
   * The queue of workspace erasures after one run of the erase job. The age
   * is the metric `workspace_erasure_queue_age_seconds`.
   */
  readonly 'workspace.erasure.queue': {
    readonly queued: number;
    readonly oldestAgeSeconds: number;
  };
  /** A queued erasure is older than the bound that the privacy notice names. */
  readonly 'workspace.erasure.overdue': {
    readonly oldestAgeSeconds: number;
    readonly boundSeconds: number;
  };
  /** One erase batch failed. The class names the failure without its text. */
  readonly 'workspace.erasure.failed': {
    readonly errorClass: string;
    readonly attempts: number;
  };
  readonly 'notifications.health': {
    readonly overdueSchedules: number;
    readonly overdueDeliveries: number;
    readonly missedSchedules: number;
    readonly failedAttempts: number;
    readonly deadLetters: number;
    readonly acceptedWithoutReceipt: number;
    readonly unknownReceiptGaps: number;
    readonly monitoredReceipts: number;
    readonly monitoredReceiptGaps: number;
    readonly lateReceipts: number;
    readonly receiptResends: number;
    readonly maxDispatchLagSeconds: number;
  };
  /**
   * One sync notice stream opened or closed, or one upgrade was refused
   * (record 0129). The record names the reason only: no account, no session,
   * no workspace and no frame.
   */
  readonly 'notices.opened': Record<string, never>;
  readonly 'notices.closed': { readonly reason: string };
  readonly 'notices.refused': { readonly reason: string };
  /** The listener of the process lost its connection, or listens again. */
  readonly 'notices.listener_lost': Record<string, never>;
  readonly 'notices.listener_restored': Record<string, never>;
  /**
   * One refusal of the reader path of a published link.
   *
   * The cause reaches the operator and reaches no answer, which is the rule of
   * decision 0030. The record names no link, no note and no account, so a log
   * of it discloses nothing that the refusal itself hides.
   */
  readonly 'published.refused': {
    readonly cause: string;
  };
  readonly 'auth.debug': { readonly source: 'better-auth' };
  readonly 'auth.info': { readonly source: 'better-auth' };
  readonly 'auth.warning': { readonly source: 'better-auth' };
  /**
   * The breach service did not answer, so a new password was accepted
   * without the check (record 0116). The record names no password.
   */
  readonly 'auth.breach_check_unavailable': Record<string, never>;
  readonly 'auth.failed': { readonly source: 'better-auth' };
  readonly 'auth.sign_up_mail_failed': Record<string, never>;
  /**
   * This process obeys a changed switch of the operator. `off` turns the
   * feature off for the reason that the operator gave, and `removed` lets the
   * environment decide again.
   */
  readonly 'feature.switched': {
    readonly feature: string;
    readonly switch: 'off' | 'removed';
    readonly reason?: string;
  };
  /** The switches cannot be read, so the last known ones stay. */
  readonly 'feature.read_failed': Record<string, never>;
  /**
   * A mail budget was used up, so the server did not send one message
   * (records 0121 and 0141). `address` is the hourly budget of one address
   * and `signup_day` is the daily sign-up budget of a hosted installation.
   * The record never names the address.
   */
  readonly 'mail.budget_exhausted': {
    readonly scope: 'address' | 'signup_day';
  };
  /**
   * The edge gate refused a request that did not come through the edge. The
   * record names the listener and the route template, and never the proof
   * or a secret.
   */
  readonly 'edge.proof_refused': {
    readonly listener: 'public' | 'operator';
    readonly route: string;
  };
  /** A welcome note stays pending. No error message or note data is logged. */
  readonly 'welcome_note.failed': { readonly code: string };
  readonly 'welcome_note.refused': { readonly code: string };
  /**
   * Product analytics. A record names an event name, a reason and a count,
   * and never a property value of a dropped event or an account id. The
   * `log` sink writes each event with its pseudonym and its checked values.
   */
  readonly 'analytics.event': {
    readonly name: string;
    readonly distinctId: string;
    readonly properties: Readonly<Record<string, string | number | boolean>>;
  };
  readonly 'analytics.dropped': {
    readonly reason: string;
    readonly count: number;
  };
  readonly 'analytics.sink_failed': {
    readonly sink: string;
    readonly cause: string;
    readonly events: number;
  };
  readonly 'web.problem': { readonly problemCode: string };
  readonly 'web.notices_unavailable': Record<string, never>;
  /**
   * A route boundary of the web application held a render failure
   * (record 0161). The record names the boundary and the name of the error
   * only: the message of an error can hold the text of a note.
   */
  readonly 'web.render_failed': {
    readonly scope: 'application' | 'page';
    readonly cause: 'load' | 'stop';
    readonly errorName: string;
  };
};

/** One catalogued event name. */
export type LogEventName = keyof LogEventFields;

/** Fixed level and allowed field names of each event. */
export const logEventCatalog = {
  'http.request.completed': {
    level: 'info',
    fields: ['method', 'url', 'statusCode', 'durationMs'],
  },
  'http.request.failed': { level: 'error', fields: ['errorName'] },
  'http.readiness.failed': { level: 'warn', fields: ['check', 'durationMs'] },
  'http.response.rejected': {
    level: 'error',
    fields: ['statusCode', 'mediaType', 'reason'],
  },
  'archive.backend_recovery': { level: 'warn', fields: ['pending'] },
  'maintenance.failed': { level: 'error', fields: ['job'] },
  'maintenance.retry': { level: 'info', fields: ['job'] },
  'workspace.erasure.queue': {
    level: 'info',
    fields: ['queued', 'oldestAgeSeconds'],
  },
  'workspace.erasure.overdue': {
    level: 'error',
    fields: ['oldestAgeSeconds', 'boundSeconds'],
  },
  'workspace.erasure.failed': {
    level: 'error',
    fields: ['errorClass', 'attempts'],
  },
  'maintenance.completed': { level: 'info', fields: ['job', 'durationMs'] },
  'database.query_failed': {
    level: 'warn',
    fields: ['pool', 'kind', 'verb'],
  },
  'database.commit_slow': {
    level: 'warn',
    fields: ['pool', 'verb', 'durationMs'],
  },
  'database.write_slow': {
    level: 'warn',
    fields: ['pool', 'verb', 'durationMs'],
  },
  'database.checkout_failed': {
    level: 'warn',
    fields: ['pool', 'waitMs', 'cause'],
  },
  'import.cleanup_failed': { level: 'warn', fields: ['step'] },
  'notifications.health': {
    level: 'info',
    fields: [
      'overdueSchedules',
      'overdueDeliveries',
      'missedSchedules',
      'failedAttempts',
      'deadLetters',
      'acceptedWithoutReceipt',
      'unknownReceiptGaps',
      'monitoredReceipts',
      'monitoredReceiptGaps',
      'lateReceipts',
      'receiptResends',
      'maxDispatchLagSeconds',
    ],
  },
  'notices.opened': { level: 'debug', fields: [] },
  'notices.closed': { level: 'debug', fields: ['reason'] },
  'notices.refused': { level: 'info', fields: ['reason'] },
  'notices.listener_lost': { level: 'warn', fields: [] },
  'notices.listener_restored': { level: 'info', fields: [] },
  'published.refused': { level: 'info', fields: ['cause'] },
  'auth.debug': { level: 'debug', fields: ['source'] },
  'auth.info': { level: 'info', fields: ['source'] },
  'auth.warning': { level: 'warn', fields: ['source'] },
  'auth.breach_check_unavailable': { level: 'warn', fields: [] },
  'auth.failed': { level: 'error', fields: ['source'] },
  'auth.sign_up_mail_failed': { level: 'error', fields: [] },
  'feature.switched': {
    level: 'warn',
    fields: ['feature', 'switch', 'reason'],
  },
  'feature.read_failed': { level: 'warn', fields: [] },
  'mail.budget_exhausted': { level: 'warn', fields: ['scope'] },
  'edge.proof_refused': { level: 'warn', fields: ['listener', 'route'] },
  'welcome_note.failed': { level: 'error', fields: ['code'] },
  'welcome_note.refused': { level: 'warn', fields: ['code'] },
  'analytics.event': {
    level: 'info',
    fields: ['name', 'distinctId', 'properties'],
  },
  'analytics.dropped': { level: 'warn', fields: ['reason', 'count'] },
  'analytics.sink_failed': {
    level: 'warn',
    fields: ['sink', 'cause', 'events'],
  },
  'web.problem': { level: 'warn', fields: ['problemCode'] },
  'web.notices_unavailable': { level: 'warn', fields: [] },
  'web.render_failed': {
    level: 'error',
    fields: ['scope', 'cause', 'errorName'],
  },
} as const satisfies Readonly<
  Record<
    LogEventName,
    {
      readonly level: LogLevel;
      readonly fields: readonly string[];
    }
  >
>;

/** One complete record. Event fields sit beside the shared fields. */
export type LogRecord = Readonly<Record<string, unknown>>;

/** A runtime adapter that writes one complete record. */
export type LogSink = {
  write(record: LogRecord): void;
};

/** The only API that application code uses to write a log record. */
export type Logger = {
  bind(context: LogContext): Logger;
  emit<Event extends LogEventName>(
    event: Event,
    fields: LogEventFields[Event],
  ): void;
};

/** Options of one logger. */
export type LoggerOptions = {
  /** The time of a record. Tests fix it. */
  readonly now?: () => string;
  /**
   * The context of the work that runs now, read at each record. A server
   * reads it from the request or the job, so no call site binds it.
   */
  readonly ambient?: () => LogContext;
};

/**
 * Builds one logger over a sink.
 *
 * Each record holds the event, its level, its time, the context fields and
 * the catalogued fields of its event, in that order. A bound context wins
 * over the ambient one. Every context passes the schema and every string
 * field passes the redaction step, so no call site can skip either.
 */
export function createLogger(
  sink: LogSink,
  options: LoggerOptions = {},
  context: LogContext = {},
): Logger {
  const now = options.now ?? (() => new Date().toISOString());
  return {
    bind(bound): Logger {
      return createLogger(sink, options, {
        ...context,
        ...parseLogContext(bound),
      });
    },
    emit(event, fields): void {
      const definition = logEventCatalog[event];
      const supplied = Object.fromEntries(Object.entries(fields));
      const record: Record<string, unknown> = {
        event,
        level: definition.level,
        time: now(),
      };
      const merged = {
        ...parseLogContext(options.ambient?.() ?? {}),
        ...context,
      };
      for (const field of logContextFields) {
        const value = merged[field];
        if (value !== undefined) record[field] = value;
      }
      for (const name of definition.fields) {
        if (name in supplied) record[name] = redactValue(supplied[name]);
      }
      sink.write(record);
    },
  };
}

/** Builds an in-memory sink for tests and returns its live record list. */
export function createMemorySink(): {
  readonly sink: LogSink;
  readonly records: readonly LogRecord[];
} {
  const records: LogRecord[] = [];
  return {
    records,
    sink: {
      write(record): void {
        records.push(record);
      },
    },
  };
}
