/** Browser-safe structured logging with one typed event catalog. */
import {
  logContextRules,
  type LogContext,
  type logContextSchema,
} from './context.ts';
import {
  defineLogger,
  memorySink,
  type LogLevel,
  type LoggerOf,
  type OptionsOf,
  type RecordOf,
  type SinkOf,
} from './define.ts';

export {
  clientKinds,
  contextAttributes,
  logContextFields,
  logContextSchema,
  parseLogContext,
  processFields,
  requestFields,
  routeGroups,
  type ClientKind,
  type LogContext,
  type LogContextField,
  type RouteGroup,
} from './context.ts';
export { redactText, redactValue, redactedMarker } from './redact.ts';

export {
  defineContext,
  defineLogger,
  memorySink,
  oneOf,
  pattern,
  type CatalogOf,
  type ContextOf,
  type ContextRules,
  type LogLevel,
  type LoggerOf,
  type OptionsOf,
  type RecordOf,
  type SinkOf,
} from './define.ts';

/** The names of the maintenance jobs. A name is a metric label, so the set is closed. */
export const maintenanceJobs = [
  'sync',
  'attachments',
  'objects',
  'publications',
  'tag-renames',
  'attempts',
  'pending',
  'streams',
  'trials',
  'schedules',
  'planner',
  'sender',
  'removals',
  'oauth-clients',
  'oauth-repeats',
  'usage',
  'notes',
  'workspace-erasure',
] as const;
export type MaintenanceJob = (typeof maintenanceJobs)[number];

/** A cleanup step of an import that can fail after the import answered. */
export type ImportCleanupStep =
  | 'release_reservation'
  | 'storage_cleanup'
  | 'remove_unconfirmed_upload'
  | 'remove_object'
  | 'confirm_object_removal'
  | 'close_scratch_file'
  | 'remove_closed_import';

/** Why the download of an export ended before its archive was complete. */
export type ExportStopReason =
  | 'missing_bytes'
  | 'missing_note'
  | 'changed_size'
  | 'storage_error'
  | 'database_error'
  | 'access_lost'
  | 'lease_lost'
  | 'unexpected';

/** Why an export ran with no look at the pictures of the storage. */
export type ExportUncheckedReason =
  'refused' | 'incomplete_list' | 'time_limit' | 'look_limit';

/** Fields accepted by each event. */
export type LogEventFields = {
  readonly 'http.request.completed': {
    readonly method: string;
    readonly url: string;
    readonly statusCode: number;
    readonly durationMs: number;
    /** The code of the problem that a refused request got. */
    readonly problemCode?: string;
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
  /**
   * The main thread did not answer for this time. The stack names functions
   * and places in the code only, and holds no value.
   */
  readonly 'process.stalled': {
    readonly durationMs: number;
    readonly stack: string;
  };
  /**
   * The end of a stall. `recovered` is a main thread that answers again,
   * `stopped` is a process that the server ends at the limit, and
   * `stop_failed` is one that it could not end, so the stall continues.
   */
  readonly 'process.stall_ended': {
    readonly durationMs: number;
    readonly outcome: 'recovered' | 'stopped' | 'stop_failed';
  };
  readonly 'maintenance.failed': { readonly job: MaintenanceJob };
  /**
   * A search took too long, so the text index answered. The record holds no
   * word of the search and no name of a workspace.
   */
  readonly 'search.stopped': Readonly<Record<string, never>>;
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
  /**
   * A clean-up could not delete the objects of images or of a deleted
   * workspace. The next run tries again.
   */
  readonly 'attachment.deletion_failed': {
    readonly target: 'images' | 'workspace';
    readonly reason: 'refused' | 'incomplete_list' | 'unavailable';
  };
  /** The download of an export broke, and the person got no reason. */
  readonly 'export.stopped': { readonly reason: ExportStopReason };
  /** An export left out this number of pictures that the server cannot find. */
  readonly 'export.incomplete': { readonly count: number };
  /**
   * An export ran with no look at the pictures of the storage. The reason
   * `refused` means that the key of the storage needs the permission to list.
   */
  readonly 'export.unchecked': { readonly reason: ExportUncheckedReason };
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
  /**
   * The worker that parses the large notes gave no result, so the save of the
   * note failed. The reason is `exit`, `deadline`, `memory` or `error`.
   */
  readonly 'note_parser.failed': { readonly reason: string };
  /**
   * A document needs much work to load, because it holds an unusual history.
   * The record comes at most one time in an hour for each document.
   */
  readonly 'document.large_load': {
    readonly fileId: string;
    readonly work: number;
  };
  /**
   * The process that checks an image ended with no answer. The detail is the
   * start of its error output, with no path of the image.
   */
  readonly 'image_check.failed': {
    readonly exitCode: number | null;
    readonly signal: string | null;
    readonly detail: string;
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
    readonly goneRecipients: number;
    readonly finishedRecipients: number;
    readonly acceptedWithoutReceipt: number;
    readonly unknownReceiptGaps: number;
    readonly monitoredReceipts: number;
    readonly monitoredReceiptGaps: number;
    readonly lateReceipts: number;
    readonly receiptFailureRecipients: number;
    readonly receiptResends: number;
    readonly maxDispatchLagSeconds: number;
  };
  /**
   * One sync notice stream opened or closed, or one upgrade was refused. The
   * record names the reason only: no account, no session, no workspace and no
   * frame.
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
   * The cause reaches the operator and reaches no answer. The record names no
   * link, no note and no account, so a log of it discloses nothing that the
   * refusal itself hides.
   */
  readonly 'published.refused': {
    readonly cause: string;
  };
  /**
   * A published picture that the cleaner of its private data did not read to
   * its end. The reader got zeros from there on. The record names no picture.
   */
  readonly 'published.picture_fault': {
    readonly fault: 'unknown' | 'broken';
  };
  readonly 'auth.debug': { readonly source: 'better-auth' };
  readonly 'auth.info': { readonly source: 'better-auth' };
  readonly 'auth.warning': { readonly source: 'better-auth' };
  /**
   * The breach service did not answer, so a new password was accepted
   * without the check. The record names no password.
   */
  readonly 'auth.breach_check_unavailable': Record<string, never>;
  readonly 'auth.failed': { readonly source: 'better-auth' };
  /**
   * An app used a refresh token that a refresh already replaced. `repeated`
   * gave the same answer again, `restarted` took back an answer that nobody
   * received, and `disconnected` ended the connection, because somebody used
   * the new tokens. The record names no token, app or account.
   */
  readonly 'oauth.refresh_repeated': {
    readonly outcome: 'repeated' | 'restarted' | 'disconnected' | 'refused';
    readonly ageSeconds: number;
  };
  readonly 'auth.sign_up_mail_failed': Record<string, never>;
  /**
   * The message of a sign-up did not go, and its pending user stays, because
   * the database did not remove it. Google refuses the address until the
   * pending user expires or a new sign-up replaces it.
   */
  readonly 'auth.sign_up_removal_failed': { readonly errorName: string };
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
   * The hourly mail budget of one address was used up, so the server did not
   * send one message. The record never names the address.
   */
  readonly 'mail.budget_exhausted': {
    readonly scope: 'address';
  };
  /**
   * One message did not go. `provider` is a refusal or a failure of the mail
   * service, and `budget` is the quota that this server keeps. The record
   * names the kind of the failure, and never the address or the answer of the
   * mail service.
   */
  readonly 'mail.failed': {
    readonly source: 'provider' | 'budget';
    readonly reason: string;
  };
  /** The messages of a day or a month in UTC reached a warning count. */
  readonly 'mail.quota_near': {
    readonly period: 'day' | 'month';
    readonly sent: number;
  };
  /** The database did not read or did not add the count of the messages. */
  readonly 'mail.count_failed': { readonly errorName: string };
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
   * A route boundary of the web application held a render failure. The record
   * names the boundary and the name of the error only: the message of an error
   * can hold the text of a note.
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
    fields: ['method', 'url', 'statusCode', 'durationMs', 'problemCode'],
  },
  'http.request.failed': { level: 'error', fields: ['errorName'] },
  'http.readiness.failed': { level: 'warn', fields: ['check', 'durationMs'] },
  'http.response.rejected': {
    level: 'error',
    fields: ['statusCode', 'mediaType', 'reason'],
  },
  'archive.backend_recovery': { level: 'warn', fields: ['pending'] },
  'process.stalled': { level: 'error', fields: ['durationMs', 'stack'] },
  'process.stall_ended': { level: 'error', fields: ['durationMs', 'outcome'] },
  'maintenance.failed': { level: 'error', fields: ['job'] },
  'search.stopped': { level: 'warn', fields: [] },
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
  'note_parser.failed': { level: 'error', fields: ['reason'] },
  'document.large_load': { level: 'warn', fields: ['fileId', 'work'] },
  'image_check.failed': {
    level: 'error',
    fields: ['exitCode', 'signal', 'detail'],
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
  'attachment.deletion_failed': {
    level: 'error',
    fields: ['target', 'reason'],
  },
  'export.stopped': { level: 'error', fields: ['reason'] },
  'export.unchecked': { level: 'warn', fields: ['reason'] },
  'export.incomplete': { level: 'warn', fields: ['count'] },
  'notifications.health': {
    level: 'info',
    fields: [
      'overdueSchedules',
      'overdueDeliveries',
      'missedSchedules',
      'failedAttempts',
      'deadLetters',
      'goneRecipients',
      'finishedRecipients',
      'acceptedWithoutReceipt',
      'unknownReceiptGaps',
      'monitoredReceipts',
      'monitoredReceiptGaps',
      'lateReceipts',
      'receiptFailureRecipients',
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
  'published.picture_fault': { level: 'warn', fields: ['fault'] },
  'auth.debug': { level: 'debug', fields: ['source'] },
  'auth.info': { level: 'info', fields: ['source'] },
  'auth.warning': { level: 'warn', fields: ['source'] },
  'auth.breach_check_unavailable': { level: 'warn', fields: [] },
  'auth.failed': { level: 'error', fields: ['source'] },
  'oauth.refresh_repeated': {
    level: 'info',
    fields: ['outcome', 'ageSeconds'],
  },
  'auth.sign_up_mail_failed': { level: 'error', fields: [] },
  'auth.sign_up_removal_failed': { level: 'error', fields: ['errorName'] },
  'feature.switched': {
    level: 'warn',
    fields: ['feature', 'switch', 'reason'],
  },
  'feature.read_failed': { level: 'warn', fields: [] },
  'mail.budget_exhausted': { level: 'warn', fields: ['scope'] },
  'mail.failed': { level: 'error', fields: ['source', 'reason'] },
  'mail.quota_near': { level: 'warn', fields: ['period', 'sent'] },
  'mail.count_failed': { level: 'error', fields: ['errorName'] },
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
export type LogRecord = RecordOf<LogEventName>;

/** A runtime adapter that writes one complete record. */
export type LogSink = SinkOf<LogEventName>;

/** The only API that application code uses to write a log record. */
export type Logger = LoggerOf<LogContext, LogEventFields>;

/** Options of one logger. */
export type LoggerOptions = OptionsOf<LogContext>;

/** Builds one logger over a sink. */
export const createLogger = defineLogger<
  LogEventFields,
  typeof logContextSchema
>(logEventCatalog, logContextRules);

/** Builds an in-memory sink for tests and returns its live record list. */
export const createMemorySink = memorySink<LogEventName>;
