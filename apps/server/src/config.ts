/**
 * Server configuration.
 *
 * Configuration is read once from the environment and validated against a JSON
 * Schema 2020-12 document with Ajv. Loading fails closed: an absent value, an
 * empty value, or a value outside its stated range stops startup instead of
 * falling back to a default that a deployment did not choose.
 */
import {
  readBrowserErrorSettings,
  readSentrySettings,
  SentrySettingsError,
  type BrowserErrorSettings,
  sentryVariables,
} from './telemetry/settings.ts';
import {
  readNotificationSettings,
  type NotificationSettings,
} from './notifications/settings.ts';
import type { SchemaObject } from '@tidynotebook/api-contract';
import { compileSchema, describeIssues } from '@tidynotebook/api-contract';
import {
  defaultAccountLimitBytes,
  defaultInvitationLifetimeHours,
  defaultPendingAccountHours,
  defaultProofDifficulty,
  maxAccountLimitBytes,
  maxInvitationLifetimeHours,
  maxPendingAccountHours,
  maxLegalVersionLength,
  maxProofDifficulty,
  minProofDifficulty,
  legalDocumentNames,
  mailSecurities,
  readMailSettings,
  maxArchiveBytes,
  importPartBytes,
  maxLegalTextBytes,
  templateBlanks,
  type LegalDocumentName,
  type LegalDocuments,
  type MailSettingsProblem,
  type OpenRegistrationPart,
  type RegistrationPolicy,
  type StoredMailSettings,
  openRegistrationMissing,
  registrationPolicies,
  productName,
  controlStandings,
  isAccountPlanLimits,
  maxRemoveAfterDays,
  type NewAccountSettings,
  type UsageCaps,
} from '@tidynotebook/core';
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import {
  holdsDevelopmentPassword,
  type ObjectStoreSettings,
} from '@tidynotebook/storage-server';
import {
  readOrigin,
  withMcpOrigin,
  readServedOrigins,
  type ServedOrigin,
} from './served-origins.ts';
import { readEdgeProof, type EdgeGateConfig } from './edge-gate.ts';
import { readTrustedProxies } from './trusted-proxies.ts';
import {
  analyticsSchemaProperties,
  analyticsVariables,
  readAnalyticsConfig,
  type AnalyticsConfig,
} from './analytics/config.ts';
import {
  readTurnstileConfig,
  turnstileSchemaProperties,
  turnstileVariables,
  type TurnstileConfig,
} from './auth/turnstile.ts';
import {
  googleSchemaProperties,
  googleVariables,
  readGoogleConfig,
  type GoogleConfig,
} from './auth/google.ts';

const logLevels = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'silent',
] as const;

/** Accepted structured log levels. */
export type LogLevel = (typeof logLevels)[number];

function isLogLevel(value: string): value is LogLevel {
  return logLevels.some((level) => level === value);
}

/** The mail server as separate fields, with the password open. */
export type MailFields = Omit<StoredMailSettings, 'passwordSealed'> & {
  readonly password: string | null;
};

/**
 * The mail transport that the environment names, when it names one.
 *
 * An operator names it as one SMTP URL or as separate fields, and never as
 * both (record 0150). The fields need no percent encoding, so a user name or
 * a password with a reserved character reaches the mail server as written.
 */
export type MailConfig =
  | {
      readonly kind: 'url';
      /** SMTP URL of the transport, for example `smtps://user:secret@host:465`. */
      readonly smtpUrl: string;
      /** Address that a message is sent from. */
      readonly from: string;
    }
  | {
      readonly kind: 'fields';
      readonly fields: MailFields;
    };

/** Validated server configuration. */
export type ServerConfig = {
  /**
   * Canonical origin of this deployment.
   *
   * It is the first entry of `servedOrigins`. It decides the base URL of the
   * identity routes and the secure cookie flag. It does not decide the
   * listening socket, which `listen` below holds. See
   * [decision 0042](https://github.com/tidynotebook/tidynotebook/blob/f6a81621c7116d9cdf87f1a5bb3bfd2811a90afe/docs/decisions/0042-the-listening-socket-is-not-the-public-origin.md).
   */
  readonly origin: string;
  /** Optional support address shown in every email (record 0232). */
  readonly mailSupportUrl: string | null;
  /** MCP is off when this setting is absent (0225). */
  readonly mcpOrigin: string | null;
  readonly openaiAppsChallenge: string | null;
  /** PostgreSQL connection URL of the runtime role. */
  readonly databaseUrl: string;
  /**
   * PostgreSQL connection URL of the identity role.
   *
   * Only the Better Auth pool uses it. That role holds every right on the four
   * Better Auth tables and no right anywhere else, and the runtime role holds
   * no right on those four tables, so the application cannot read a session
   * token, a password hash, or a reset token through any query.
   */
  readonly authDatabaseUrl: string;
  /**
   * The directory of the server for the files of one request, and the
   * object store itself when `objectStore` names the file store.
   */
  readonly storageRoot: string;
  /**
   * Where every byte that outlives one request lives (record 0192): the
   * directory of `storageRoot`, or an S3 compatible store with its key pair
   * (record 0207).
   */
  readonly objectStore: ObjectStoreConfig;
  readonly archiveIntakeV2: boolean;
  readonly archiveInactivityCleanup: boolean;
  /** Secret that signs sessions and tokens. */
  readonly authSecret: string;
  readonly notifications: NotificationSettings;
  /**
   * Every origin that this deployment serves and its role, the canonical one
   * first and the published origin, when there is one, last.
   *
   * It is the one list. The cookie write check, the trusted list of the
   * identity routes, and the Host allowlist all read it, and only an
   * `application` origin is trusted for a write. See
   * [decision 0039](https://github.com/tidynotebook/tidynotebook/blob/f6a81621c7116d9cdf87f1a5bb3bfd2811a90afe/docs/decisions/0039-one-list-of-served-origins.md)
   * and [record 0118](https://github.com/tidynotebook/tidynotebook/blob/f6a81621c7116d9cdf87f1a5bb3bfd2811a90afe/docs/decisions/0118-a-published-page-of-a-public-installation-has-its-own-origin.md).
   */
  readonly servedOrigins: readonly ServedOrigin[];
  /**
   * The socket that this process listens on.
   *
   * A proxy in front publishes the origin above on its own address, so the
   * public address and this socket are two different things.
   */
  readonly listen: {
    readonly host: string;
    readonly port: number;
  };
  /**
   * The second socket of the operator API, on the host of `listen`, or `null`
   * when the operator API answers on `listen`. No public domain may route to
   * it. See `./edge-gate.ts`.
   */
  readonly operatorListen: {
    readonly host: string;
    readonly port: number;
  } | null;
  /**
   * The proxies whose forwarded headers this deployment believes.
   *
   * An empty list trusts nothing, so the client address is the peer address
   * of the socket. `apps/server/src/trusted-proxies.ts` builds the list and
   * `apps/server/src/plugins/instance.ts` gives it to Fastify. See
   * [decision 0043](https://github.com/tidynotebook/tidynotebook/blob/f6a81621c7116d9cdf87f1a5bb3bfd2811a90afe/docs/decisions/0043-one-decider-of-the-client-address.md).
   */
  readonly trustedProxies: readonly string[];
  /**
   * The edge proof of `./edge-gate.ts`, `null` unless the deployment names
   * it, and whether the operator API has its own listener.
   */
  readonly edgeGate: EdgeGateConfig;
  /** Level of the structured log. `silent` disables logging. */
  readonly logLevel: LogLevel;
  /**
   * Request limits applied before a handler runs.
   *
   * This is the one place that names a body limit. `bodyBytes` covers every
   * route, and the operator sets it. The upload and the import carry one file
   * each, so their bounds are fixed: the file bound, and a body bound that is
   * the file bound plus `multipartEnvelopeBytes`. `plugins/register.ts` gives
   * each route its body bound, and the two handlers read their file bound
   * here.
   */
  readonly limits: {
    readonly bodyBytes: number;
    /** The largest attachment file of one upload. */
    readonly attachmentBytes: number;
    /** The largest body of one upload. */
    readonly uploadBodyBytes: number;
    /** The largest workspace archive of one import. */
    readonly archiveBytes: number;
    /**
     * The largest body of one part of an import (record 0192). A part is
     * the bytes alone, with no form around them.
     */
    readonly importPartBytes: number;
    readonly headerBytes: number;
    /**
     * The total receive bound of every request.
     *
     * The Node HTTP server owns it, and it cannot hold one value per route.
     * It must therefore cover the largest declared body of any route, which
     * is the attachment upload, at a modest rate over a slow link. The two
     * bounds that stay tight are the header bound of `plugins/instance.ts` and
     * `uploadIdleTimeoutMs` below.
     */
    readonly requestTimeoutMs: number;
    /**
     * The longest gap between two chunks of an upload body.
     *
     * A large file over a slow link is not an attack, so the upload route
     * bounds idle time instead of total time. It must stay shorter than
     * `requestTimeoutMs`, or the total bound always fires first and the
     * caller reads the bare answer of the framework instead of a problem
     * body. `plugins/body-idle-timeout.ts` holds the rule.
     */
    readonly uploadIdleTimeoutMs: number;
  };
  /** Attempt limit for the public setup and authentication routes. */
  readonly rateLimit: {
    readonly windowSeconds: number;
    readonly max: number;
    /** The maximum of the first-party ingest in one window. */
    readonly ingestMax: number;
    /**
     * The limits of single routes. An unset limit of a route takes the
     * window and the maximum above, so an installation that sets none keeps
     * one limit. The mail limit of one address keeps 3 messages in an hour,
     * and the account limit of a sign-in is off until its maximum is set.
     */
    readonly routes: RouteLimits;
  };
  /**
   * Mail transport of local password recovery, or `null`.
   *
   * When it is `null`, recovery by email is disabled and the documented path
   * is the operator command `pnpm account:recover`.
   */
  readonly mail: MailConfig | null;
  /** Life of one browser session, in seconds. */
  readonly sessionMaxAgeSeconds: number;
  /**
   * The accounts of the installation (records 0108, 0112).
   *
   * `limitBytes` is the byte limit that a new account starts with. An
   * administrator changes the limit of one account afterwards.
   * `invitationLifetimeHours` is how long a new invitation stays valid.
   * `pendingHours` is how long a sign-up of open registration waits for its
   * verification before the hourly run removes it (record 0114).
   * `proofDifficulty` is how many leading zero bits the proof of work of a
   * sign-up needs (record 0115). `standing` and `removeAfterSeconds` are the
   * controls that a new account starts with (record 0189): with no setting
   * it is active with no removal time, as before. These three members are
   * the `NewAccountSettings` of a registration.
   */
  readonly accounts: NewAccountSettings & {
    readonly limitBytes: bigint;
    readonly invitationLifetimeHours: number;
    readonly pendingHours: number;
    readonly proofDifficulty: number;
  };
  /**
   * Whether a new password is checked against the range service of Have I
   * Been Pwned (record 0116). An installation with no outbound network sets
   * `TIDYNOTEBOOK_BREACH_CHECK` to `off`.
   */
  readonly breachCheck: boolean;
  /**
   * The Cloudflare Turnstile check of a sign-up, or `null` when it is off
   * (record 0261). It is off unless `TIDYNOTEBOOK_SIGNUP_TURNSTILE` is `on`.
   */
  readonly turnstile: TurnstileConfig | null;
  /**
   * The Google OAuth client of the sign-in with Google, or `null` when it is
   * off. It is off unless both `TIDYNOTEBOOK_GOOGLE_CLIENT_ID` and
   * `TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET` hold a value.
   */
  readonly google: GoogleConfig | null;
  /**
   * The browser error reports, or `null` when `TIDYNOTEBOOK_SENTRY_WEB_DSN` is
   * empty. The browser sends each report to the ingest of this server, which
   * sends it on to this DSN.
   */
  readonly browserErrors: BrowserErrorSettings | null;
  readonly disableScheduledAccountRemoval: boolean;
  /**
   * The terms and the privacy notice of the installation, or `null` for
   * none (record 0120). The operator names both, or neither. A document
   * that a file holds has the address of its page on the canonical origin
   * (record 0140).
   */
  readonly legalDocuments: LegalDocuments | null;
  /**
   * The Markdown file of each legal document that this server serves, or
   * `null` for a document at an external address (record 0140).
   * `loadLegalTexts` reads them.
   */
  readonly legalFiles: LegalFiles;
  /**
   * The one secret of the operator API, or `null` for none (record 0190).
   * With no secret every operator operation answers 404 with the code
   * `operator_off`. It comes from `TIDYNOTEBOOK_OPERATOR_TOKEN` or from the file
   * of `TIDYNOTEBOOK_OPERATOR_TOKEN_FILE` (record 0207).
   */
  readonly operatorToken: string | null;
  /**
   * The one-time code that the first account must give, or `null` when the
   * first account needs no code. It comes from `TIDYNOTEBOOK_SETUP_CODE` or from
   * the file of `TIDYNOTEBOOK_SETUP_CODE_FILE`, which the init command of
   * `deploy/compose.yaml` writes. A hosted installation sets neither, so its
   * setup does not change.
   */
  readonly setupCode: string | null;
  readonly hostedPlanWriterIdentity: {
    readonly replicaId: string | null;
    readonly deploymentId: string | null;
    readonly buildCommit: string | null;
  };
  /**
   * The account portal of the operator, as a full address with no query, or
   * `null` (record 0190). `openAccountPortal` answers a path of it with a
   * handoff token, and a locked account links it (record 0201). A portal
   * needs `operatorToken`, because it redeems the handoff through the
   * operator API, so startup stops when it has none.
   */
  readonly accountPortal: string | null;
  readonly hostedPlanDisplay: boolean;
  /**
   * The registration policy that the environment names, or `null` for none
   * (record 0206). A named policy wins over the setting of the application
   * and locks it, and the server writes it into the stored row at its start.
   * The open policy needs the mail transport and both legal documents of the
   * environment, so startup stops without them.
   */
  readonly registrationPolicy: RegistrationPolicy | null;
  /**
   * The caps of the installation for one calendar month in UTC (record
   * 0193), each `null` for none: the bytes of the published pages, the bytes
   * of the downloads, and the write calls and the read calls to an S3 store.
   * With no cap and no limit of an account, nothing is checked.
   */
  readonly usageCaps: UsageCaps;
  /**
   * The product analytics sink and its policy. It is off unless
   * `TIDYNOTEBOOK_ANALYTICS` names a sink, so a self-hosted installation sends
   * no usage event unless its operator chooses to.
   */
  readonly analytics: AnalyticsConfig;
  /**
   * The stop of this process.
   *
   * `gracePeriodMs` is the wait between the moment the readiness answer
   * reports the stop and the moment the listener closes. A proxy reads that
   * answer inside the window and sends the next request elsewhere. A
   * deployment with no proxy in front sets it to zero.
   *
   * `deadlineMs` is the whole budget from the stop signal to a forced exit, so
   * one request that never completes cannot hold the process. It must be
   * longer than the grace period. The stop of the container platform must
   * allow at least this much time.
   */
  readonly shutdown: {
    readonly gracePeriodMs: number;
    readonly deadlineMs: number;
  };
};

/** The object store that the environment names (record 0192). */
export type ObjectStoreConfig =
  | { readonly kind: 'filesystem' }
  | {
      readonly kind: 's3';
      readonly bucket: string;
      readonly region: string;
      /** The address of the service, or `null` for AWS itself. */
      readonly endpoint: string | null;
      readonly accessKeyId: string;
      readonly secretAccessKey: string;
    };

/** Startup failure that names every rejected configuration entry. */
export class ConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Server configuration is not usable:\n${issues.join('\n')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

/**
 * A start that this server refuses for a cause that it states in its own
 * words, such as a build that is not whole.
 *
 * The message names what to do and holds no value, no path and no stack, so
 * the operator reads it as it is.
 */
export class StartRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StartRefusal';
  }
}

/**
 * What the operator reads when the start of the server fails.
 *
 * A configuration error states one line for each value that it refused, in
 * the words of this server. Each line names the variable and the form that it
 * needs, and never the value, so the operator reads it as it is, also when
 * the composition found it after the configuration was read. A
 * `StartRefusal` is read as it is too. Any other
 * failure is the message of a library or of the operating system, which names
 * a file, a code or a stack, so the operator reads the one sentence of
 * `general` instead.
 */
export function startFailureMessage(error: unknown, general: string): string {
  if (error instanceof ConfigError)
    return `Tidy Notebook: configuration error:\n${error.issues.join('\n')}\n`;
  if (error instanceof StartRefusal) return `Tidy Notebook: ${error.message}\n`;
  return `Tidy Notebook: ${general}\n`;
}

const variables = [
  'TIDYNOTEBOOK_ORIGIN',
  'TIDYNOTEBOOK_DATABASE_URL',
  'TIDYNOTEBOOK_AUTH_DATABASE_URL',
  'TIDYNOTEBOOK_STORAGE_ROOT',
  'TIDYNOTEBOOK_AUTH_SECRET',
  'TIDYNOTEBOOK_LOG_LEVEL',
  'TIDYNOTEBOOK_MAX_BODY_BYTES',
  'TIDYNOTEBOOK_MAX_HEADER_BYTES',
  'TIDYNOTEBOOK_REQUEST_TIMEOUT_MS',
] as const;

/**
 * Values that a deployment may leave unset.
 *
 * An absent value has a stated meaning: no additional origin serves the
 * canonical origin and nothing else, no mail transport disables recovery by
 * email, and no trusted proxy believes no forwarded header. An empty value is
 * treated as absent, so a placeholder in a Compose file cannot enable a half
 * configured transport and cannot grant trust that nobody named.
 */
export const optionalVariables = [
  'TIDYNOTEBOOK_ADDITIONAL_ORIGINS',
  'TIDYNOTEBOOK_PUBLISHED_ORIGIN',
  'TIDYNOTEBOOK_MCP_ORIGIN',
  'TIDYNOTEBOOK_OPENAI_APPS_CHALLENGE',
  'TIDYNOTEBOOK_HOST',
  'TIDYNOTEBOOK_PORT',
  'TIDYNOTEBOOK_TRUSTED_PROXIES',
  'TIDYNOTEBOOK_EDGE_PROOF_SECRETS',
  'TIDYNOTEBOOK_OPERATOR_PORT',
  'TIDYNOTEBOOK_SMTP_URL',
  'TIDYNOTEBOOK_SMTP_HOST',
  'TIDYNOTEBOOK_SMTP_PORT',
  'TIDYNOTEBOOK_SMTP_SECURITY',
  'TIDYNOTEBOOK_SMTP_USERNAME',
  'TIDYNOTEBOOK_SMTP_PASSWORD',
  'TIDYNOTEBOOK_MAIL_FROM',
  'TIDYNOTEBOOK_MAIL_SUPPORT_URL',
  'TIDYNOTEBOOK_SESSION_MAX_AGE_S',
  'TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S',
  'TIDYNOTEBOOK_RATE_LIMIT_MAX',
  'TIDYNOTEBOOK_INGEST_RATE_LIMIT_MAX',
  'TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_MAX',
  'TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_WINDOW_S',
  'TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_MAX',
  'TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_WINDOW_S',
  'TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_MAX',
  'TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_WINDOW_S',
  'TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_MAX',
  'TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_WINDOW_S',
  'TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_MAX',
  'TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_WINDOW_S',
  'TIDYNOTEBOOK_SHUTDOWN_GRACE_MS',
  'TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS',
  'TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS',
  'TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES',
  'TIDYNOTEBOOK_INVITATION_LIFETIME_HOURS',
  'TIDYNOTEBOOK_PENDING_ACCOUNT_HOURS',
  'TIDYNOTEBOOK_SIGNUP_DIFFICULTY',
  'TIDYNOTEBOOK_TERMS_URL',
  'TIDYNOTEBOOK_TERMS_FILE',
  'TIDYNOTEBOOK_TERMS_VERSION',
  'TIDYNOTEBOOK_PRIVACY_URL',
  'TIDYNOTEBOOK_PRIVACY_FILE',
  'TIDYNOTEBOOK_PRIVACY_VERSION',
  'TIDYNOTEBOOK_BREACH_CHECK',
  'TIDYNOTEBOOK_OBJECT_STORE',
  'TIDYNOTEBOOK_ARCHIVE_INTAKE_V2',
  'TIDYNOTEBOOK_ARCHIVE_INACTIVITY_CLEANUP',
  'TIDYNOTEBOOK_S3_BUCKET',
  'TIDYNOTEBOOK_S3_REGION',
  'TIDYNOTEBOOK_S3_ENDPOINT',
  'TIDYNOTEBOOK_S3_ACCESS_KEY_ID',
  'TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY',
  'TIDYNOTEBOOK_NEW_ACCOUNT_TEXT_LIMIT_BYTES',
  'TIDYNOTEBOOK_NEW_ACCOUNT_PUBLISHED_TRANSFER_LIMIT_BYTES',
  'TIDYNOTEBOOK_NEW_ACCOUNT_DOWNLOAD_LIMIT_BYTES',
  'TIDYNOTEBOOK_NEW_ACCOUNT_TEAMS',
  'TIDYNOTEBOOK_NEW_ACCOUNT_PLAN_LIMITS',
  'TIDYNOTEBOOK_NEW_ACCOUNT_COLLABORATION',
  'TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS',
  'TIDYNOTEBOOK_NEW_ACCOUNT_STANDING',
  'TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER',
  'TIDYNOTEBOOK_DISABLE_SCHEDULED_ACCOUNT_REMOVAL',
  'TIDYNOTEBOOK_OPERATOR_TOKEN',
  'TIDYNOTEBOOK_SETUP_CODE',
  'TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY',
  'TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY',
  'TIDYNOTEBOOK_PUSH_SUBJECT',
  'TIDYNOTEBOOK_NOTIFY_PRIVATE_HOSTS',
  'TIDYNOTEBOOK_ACCOUNT_PORTAL_URL',
  'TIDYNOTEBOOK_HOSTED_PLAN_DISPLAY',
  'TIDYNOTEBOOK_REGISTRATION_POLICY',
  'TIDYNOTEBOOK_PUBLISHED_TRANSFER_CAP_BYTES',
  'TIDYNOTEBOOK_DOWNLOAD_CAP_BYTES',
  'TIDYNOTEBOOK_OBJECT_WRITE_CAP',
  'TIDYNOTEBOOK_OBJECT_READ_CAP',
  ...analyticsVariables,
  ...turnstileVariables,
  ...googleVariables,
] as const;

/**
 * Every secret of the server and the variable of its file.
 *
 * An operator names each secret as the variable or as its file, never both
 * (record 0207). A file suits Compose, which mounts each secret, and the
 * variable suits a platform that gives a service variables only.
 * `loadProtectedEnvironment` reads each file before the configuration, so
 * every secret of the server follows one rule.
 */
export const protectedFiles = {
  TIDYNOTEBOOK_DATABASE_URL: 'TIDYNOTEBOOK_DATABASE_URL_FILE',
  TIDYNOTEBOOK_AUTH_DATABASE_URL: 'TIDYNOTEBOOK_AUTH_DATABASE_URL_FILE',
  TIDYNOTEBOOK_AUTH_SECRET: 'TIDYNOTEBOOK_AUTH_SECRET_FILE',
  TIDYNOTEBOOK_SMTP_URL: 'TIDYNOTEBOOK_SMTP_URL_FILE',
  TIDYNOTEBOOK_SMTP_PASSWORD: 'TIDYNOTEBOOK_SMTP_PASSWORD_FILE',
  TIDYNOTEBOOK_S3_ACCESS_KEY_ID: 'TIDYNOTEBOOK_S3_ACCESS_KEY_ID_FILE',
  TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY: 'TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY_FILE',
  TIDYNOTEBOOK_OPERATOR_TOKEN: 'TIDYNOTEBOOK_OPERATOR_TOKEN_FILE',
  TIDYNOTEBOOK_SETUP_CODE: 'TIDYNOTEBOOK_SETUP_CODE_FILE',
  TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY:
    'TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY_FILE',
  TIDYNOTEBOOK_EDGE_PROOF_SECRETS: 'TIDYNOTEBOOK_EDGE_PROOF_SECRETS_FILE',
  TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY: 'TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY_FILE',
  TIDYNOTEBOOK_ANALYTICS_ID_KEY: 'TIDYNOTEBOOK_ANALYTICS_ID_KEY_FILE',
  TIDYNOTEBOOK_TURNSTILE_SECRET_KEY: 'TIDYNOTEBOOK_TURNSTILE_SECRET_KEY_FILE',
  TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET: 'TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET_FILE',
} as const;

/** The name of one secret of the server. */
type ProtectedName = keyof typeof protectedFiles;

/** Whether a variable holds a value. An empty value is not set. */
function isSet(value: string | undefined): value is string {
  return value !== undefined && value !== '';
}

/**
 * The variable that the operator set for one secret: its file variable when
 * that names a file, or else the variable itself. A message about a secret
 * names this one, so the operator reads the name that they wrote.
 */
function secretSource(
  environment: Readonly<Record<string, string | undefined>>,
  name: ProtectedName,
): string {
  const file = protectedFiles[name];
  return isSet(environment[file]) ? file : name;
}

/**
 * Every variable that this server reads, each name once.
 *
 * The configuration reference of the guide names each one. No test holds
 * that page to this list, so a change that adds a variable also adds it to
 * the documentation.
 */
export const serverVariables: readonly string[] = [
  ...variables,
  ...optionalVariables,
  ...Object.values(protectedFiles),
  ...sentryVariables,
];

/**
 * The value of one protected file.
 *
 * A file usually ends with a line break, which is never part of the value. A
 * password can start or end with a space, so its file loses the final line
 * break alone and reads as the variable reads. Every other value is a URL or
 * a secret that holds no space, so it loses the space around it.
 */
function protectedValue(name: string, text: string): string {
  return name === 'TIDYNOTEBOOK_SMTP_PASSWORD'
    ? text.replace(/\r?\n$/, '')
    : text.trim();
}

type RawConfig = Record<(typeof variables)[number], string> &
  Partial<Record<(typeof optionalVariables)[number], string>>;

/** Loads protected configuration values from explicit files. */
export async function loadProtectedEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
): Promise<Record<string, string | undefined>> {
  const loaded: Record<string, string | undefined> = { ...environment };
  for (const [valueName, fileName] of Object.entries(protectedFiles)) {
    const direct = environment[valueName];
    const path = environment[fileName];
    if (
      direct !== undefined &&
      direct !== '' &&
      path !== undefined &&
      path !== ''
    )
      throw new ConfigError([
        `${valueName}: set either ${valueName} or ${fileName}, not both.`,
      ]);
    if (path === undefined || path === '') continue;
    let value: string;
    try {
      value = protectedValue(valueName, await readFile(path, 'utf8'));
    } catch {
      throw new ConfigError([
        `${fileName}: the protected file cannot be read.`,
      ]);
    }
    if (value === '')
      throw new ConfigError([`${fileName}: the protected file is empty.`]);
    loaded[valueName] = value;
  }
  return loaded;
}

const positiveInteger = { type: 'string', pattern: '^[1-9][0-9]{0,9}$' };
// A grace period of zero is a stated choice: the deployment has no proxy in
// front, so nothing has to observe the readiness answer before the listener
// closes.
const wholeNumber = { type: 'string', pattern: '^(0|[1-9][0-9]{0,9})$' };
const monthlyCap = { type: 'string', pattern: '^[1-9][0-9]{0,15}$' };

/**
 * The stop of a deployment that names no value of its own.
 *
 * Five seconds covers the readiness interval of a common reverse proxy, so the
 * proxy reads the stop before the listener closes. Twenty seconds is longer
 * than the grace period plus the idle bound of an upload, so a stop never ends
 * before the upload route itself would have refused a body that stopped
 * arriving. A body that is still arriving can meet the deadline, because a
 * deadline is what bounds the stop. Both values stay well inside the stop
 * period that `docker-compose.yml` gives the container.
 */
const defaultShutdownGraceMs = 5000;
const defaultShutdownDeadlineMs = 20000;

/**
 * The idle bound of an upload that names no value of its own.
 *
 * Ten seconds with no byte of the body is far longer than any pause of a
 * working connection and far shorter than the patience of a sender that
 * delivers almost nothing. It also keeps the stop coherent: the grace period
 * plus this bound stays inside the stop deadline, so a drain never ends before
 * the upload route itself would have refused.
 */
const defaultUploadIdleTimeoutMs = 10000;

/** One mebibyte, the unit of the file bounds below and of their messages. */
export const mebibyte = 1024 * 1024;

/** The largest attachment file of one upload. */
const attachmentBytes = 20 * mebibyte;

/**
 * The largest workspace archive of one import.
 *
 * It is `maxArchiveBytes` of `@tidynotebook/core`, the bound that the export
 * writer reads too, so every archive of an export comes back (issue 243).
 */
const archiveBytes = maxArchiveBytes;

/**
 * The room that a multipart body takes around its one file.
 *
 * The boundary lines, the part headers, and the small fields of the form sit
 * beside the file in the same body. The handler still refuses a file past its
 * own bound, so this room only keeps the body bound from firing first.
 */
const multipartEnvelopeBytes = 5 * mebibyte;

/**
 * The listening socket of a deployment that names no value of its own.
 *
 * Every interface is the default address, because the process usually runs in
 * a container and reaches the network through an address that it cannot know.
 * The image and the Compose file both publish port 3000 of that container on
 * the loopback address of the host. See
 * [decision 0042](https://github.com/tidynotebook/tidynotebook/blob/f6a81621c7116d9cdf87f1a5bb3bfd2811a90afe/docs/decisions/0042-the-listening-socket-is-not-the-public-origin.md).
 */
const defaultListenHost = '0.0.0.0';
const defaultListenPort = 3000;

/** The highest port number of TCP. */
const highestPort = 65535;

/**
 * Values that this release does not read.
 *
 * A deployment that still sets one stops at startup. A silent drop would
 * narrow what the installation serves, and the person who runs it would only
 * find out at the next sign-in.
 */
const removedVariables: readonly (readonly [string, string])[] = [
  [
    'TIDYNOTEBOOK_ALLOWED_HOSTS',
    'this installation does not read a host list. Name each full origin, with its scheme and its port, in TIDYNOTEBOOK_ORIGIN and TIDYNOTEBOOK_ADDITIONAL_ORIGINS.',
  ],
];

const configSchema: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  required: [...variables],
  properties: {
    TIDYNOTEBOOK_ORIGIN: {
      type: 'string',
      format: 'uri',
      pattern: '^https?://',
      maxLength: 256,
    },
    TIDYNOTEBOOK_DATABASE_URL: {
      type: 'string',
      pattern: '^postgres(ql)?://',
      maxLength: 1024,
    },
    TIDYNOTEBOOK_AUTH_DATABASE_URL: {
      type: 'string',
      pattern: '^postgres(ql)?://',
      maxLength: 1024,
    },
    TIDYNOTEBOOK_STORAGE_ROOT: {
      type: 'string',
      pattern: '^/',
      maxLength: 1024,
    },
    // A short secret cannot protect a session cookie.
    TIDYNOTEBOOK_AUTH_SECRET: { type: 'string', minLength: 32, maxLength: 512 },
    // The shape of one entry is decided by `served-origins.ts`, which refuses
    // a value that is not exactly one origin and names what to write instead.
    TIDYNOTEBOOK_ADDITIONAL_ORIGINS: { type: 'string', maxLength: 1024 },
    TIDYNOTEBOOK_PUBLISHED_ORIGIN: { type: 'string', maxLength: 1024 },
    TIDYNOTEBOOK_MCP_ORIGIN: { type: 'string', maxLength: 1024 },
    TIDYNOTEBOOK_OPENAI_APPS_CHALLENGE: {
      type: 'string',
      pattern: '^[A-Za-z0-9_-]+$',
      maxLength: 1024,
    },
    TIDYNOTEBOOK_HOST: { type: 'string', minLength: 1, maxLength: 255 },
    TIDYNOTEBOOK_PORT: positiveInteger,
    // The shape of one entry is decided by `trusted-proxies.ts`, which refuses
    // a value that names no address and no range, and names what to write.
    TIDYNOTEBOOK_TRUSTED_PROXIES: { type: 'string', maxLength: 1024 },
    TIDYNOTEBOOK_EDGE_PROOF_SECRETS: { type: 'string', maxLength: 1025 },
    TIDYNOTEBOOK_OPERATOR_PORT: positiveInteger,
    TIDYNOTEBOOK_LOG_LEVEL: { type: 'string', enum: [...logLevels] },
    TIDYNOTEBOOK_MAX_BODY_BYTES: positiveInteger,
    TIDYNOTEBOOK_MAX_HEADER_BYTES: positiveInteger,
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: positiveInteger,
    TIDYNOTEBOOK_SMTP_URL: {
      type: 'string',
      pattern: '^smtps?://',
      maxLength: 1024,
    },
    TIDYNOTEBOOK_SMTP_HOST: { type: 'string', maxLength: 255 },
    TIDYNOTEBOOK_SMTP_PORT: positiveInteger,
    TIDYNOTEBOOK_SMTP_SECURITY: { type: 'string', enum: [...mailSecurities] },
    TIDYNOTEBOOK_SMTP_USERNAME: { type: 'string', maxLength: 320 },
    TIDYNOTEBOOK_SMTP_PASSWORD: { type: 'string', maxLength: 1024 },
    TIDYNOTEBOOK_MAIL_SUPPORT_URL: { type: 'string', maxLength: 2048 },
    TIDYNOTEBOOK_MAIL_FROM: { type: 'string', minLength: 3, maxLength: 320 },
    TIDYNOTEBOOK_SESSION_MAX_AGE_S: positiveInteger,
    TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S: positiveInteger,
    TIDYNOTEBOOK_RATE_LIMIT_MAX: positiveInteger,
    TIDYNOTEBOOK_INGEST_RATE_LIMIT_MAX: positiveInteger,
    TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_MAX: positiveInteger,
    TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_WINDOW_S: positiveInteger,
    TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_MAX: positiveInteger,
    TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_WINDOW_S: positiveInteger,
    TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_MAX: positiveInteger,
    TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_WINDOW_S: positiveInteger,
    TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_MAX: positiveInteger,
    TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_WINDOW_S: positiveInteger,
    TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_MAX: positiveInteger,
    TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_WINDOW_S: positiveInteger,
    TIDYNOTEBOOK_SHUTDOWN_GRACE_MS: wholeNumber,
    TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS: positiveInteger,
    TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS: positiveInteger,
    TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES: {
      type: 'string',
      pattern: '^[1-9][0-9]{0,15}$',
    },
    TIDYNOTEBOOK_INVITATION_LIFETIME_HOURS: positiveInteger,
    TIDYNOTEBOOK_PENDING_ACCOUNT_HOURS: positiveInteger,
    TIDYNOTEBOOK_SIGNUP_DIFFICULTY: positiveInteger,
    TIDYNOTEBOOK_TERMS_URL: { type: 'string', maxLength: 2048 },
    TIDYNOTEBOOK_TERMS_FILE: { type: 'string', pattern: '^/', maxLength: 1024 },
    TIDYNOTEBOOK_TERMS_VERSION: {
      type: 'string',
      maxLength: maxLegalVersionLength,
    },
    TIDYNOTEBOOK_PRIVACY_URL: { type: 'string', maxLength: 2048 },
    TIDYNOTEBOOK_PRIVACY_FILE: {
      type: 'string',
      pattern: '^/',
      maxLength: 1024,
    },
    TIDYNOTEBOOK_PRIVACY_VERSION: {
      type: 'string',
      maxLength: maxLegalVersionLength,
    },
    TIDYNOTEBOOK_BREACH_CHECK: { type: 'string', enum: ['on', 'off'] },
    TIDYNOTEBOOK_OBJECT_STORE: { type: 'string', enum: ['filesystem', 's3'] },
    TIDYNOTEBOOK_ARCHIVE_INTAKE_V2: { type: 'string', enum: ['on', 'off'] },
    TIDYNOTEBOOK_ARCHIVE_INACTIVITY_CLEANUP: {
      type: 'string',
      enum: ['on', 'off'],
    },
    // The rule of a bucket name that every S3 compatible store shares.
    TIDYNOTEBOOK_S3_BUCKET: {
      type: 'string',
      pattern: '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$',
    },
    // R2 names `auto`, and AWS and MinIO name a region such as `us-east-1`.
    TIDYNOTEBOOK_S3_REGION: { type: 'string', pattern: '^[a-z0-9-]{1,32}$' },
    TIDYNOTEBOOK_S3_ENDPOINT: {
      type: 'string',
      format: 'uri',
      pattern: '^https?://',
      maxLength: 1024,
    },
    // A secret is checked where it is read, so no message of the schema
    // describes it.
    TIDYNOTEBOOK_S3_ACCESS_KEY_ID: { type: 'string' },
    TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY: { type: 'string' },
    TIDYNOTEBOOK_NEW_ACCOUNT_TEXT_LIMIT_BYTES: {
      type: 'string',
      pattern: '^[1-9][0-9]{0,15}$',
    },
    TIDYNOTEBOOK_NEW_ACCOUNT_PUBLISHED_TRANSFER_LIMIT_BYTES: {
      type: 'string',
      pattern: '^[1-9][0-9]{0,15}$',
    },
    TIDYNOTEBOOK_NEW_ACCOUNT_DOWNLOAD_LIMIT_BYTES: {
      type: 'string',
      pattern: '^[1-9][0-9]{0,15}$',
    },
    TIDYNOTEBOOK_NEW_ACCOUNT_PLAN_LIMITS: { type: 'string', maxLength: 256 },
    TIDYNOTEBOOK_NEW_ACCOUNT_TEAMS: { type: 'string', enum: ['true', 'false'] },
    TIDYNOTEBOOK_NEW_ACCOUNT_COLLABORATION: {
      type: 'string',
      enum: ['true', 'false'],
    },
    TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: {
      type: 'string',
      pattern: '^[1-9][0-9]{0,8}$',
    },
    TIDYNOTEBOOK_NEW_ACCOUNT_STANDING: {
      type: 'string',
      enum: [...controlStandings],
    },
    TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: {
      type: 'string',
      pattern: '^[1-9][0-9]{0,3}d$',
    },
    TIDYNOTEBOOK_DISABLE_SCHEDULED_ACCOUNT_REMOVAL: {
      type: 'string',
      enum: ['true', 'false'],
    },
    TIDYNOTEBOOK_OPERATOR_TOKEN: { type: 'string' },
    TIDYNOTEBOOK_SETUP_CODE: { type: 'string' },
    TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY: { type: 'string', maxLength: 128 },
    TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY: { type: 'string', maxLength: 128 },
    TIDYNOTEBOOK_PUSH_SUBJECT: { type: 'string', maxLength: 512 },
    TIDYNOTEBOOK_NOTIFY_PRIVATE_HOSTS: { type: 'string', maxLength: 4096 },
    TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: { type: 'string', maxLength: 2048 },
    TIDYNOTEBOOK_HOSTED_PLAN_DISPLAY: {
      type: 'string',
      enum: ['true', 'false'],
    },
    TIDYNOTEBOOK_REGISTRATION_POLICY: {
      type: 'string',
      enum: [...registrationPolicies],
    },
    // A cap of a month is a whole count that a JSON number carries (record
    // 0193), so at most sixteen digits.
    TIDYNOTEBOOK_PUBLISHED_TRANSFER_CAP_BYTES: monthlyCap,
    TIDYNOTEBOOK_DOWNLOAD_CAP_BYTES: monthlyCap,
    TIDYNOTEBOOK_OBJECT_WRITE_CAP: monthlyCap,
    TIDYNOTEBOOK_OBJECT_READ_CAP: monthlyCap,
    ...analyticsSchemaProperties,
    ...turnstileSchemaProperties,
    ...googleSchemaProperties,
  },
};

const validate = compileSchema<RawConfig>(configSchema);

function hostedWriterIdentifier(value: string | undefined): string | null {
  return value !== undefined && /^[A-Za-z0-9._:-]{1,128}$/.test(value)
    ? value
    : null;
}

/** Whether a host name always means the computer that reads it. */
function isThisComputer(host: string): boolean {
  return (
    ['127.0.0.1', '::1', 'localhost'].includes(host) ||
    host.endsWith('.localhost')
  );
}

/**
 * Refuses a public development password on an installation that another
 * computer can reach.
 *
 * The addresses decide, and no setting does, so an environment that came from
 * a development computer cannot switch the rule off. `hosts` are the listening
 * address and every served host name.
 */
function developmentPasswordIssues(
  raw: RawConfig,
  hosts: readonly string[],
): string[] {
  if (hosts.every(isThisComputer)) return [];
  return (
    ['TIDYNOTEBOOK_DATABASE_URL', 'TIDYNOTEBOOK_AUTH_DATABASE_URL'] as const
  )
    .filter((name) => holdsDevelopmentPassword(raw[name]))
    .map(
      (name) =>
        `${name}: this password is public and belongs to local development. Set a password of your own.`,
    );
}

/**
 * Reads and validates the configuration. The error names each rejected
 * variable and never repeats its value, so a log cannot leak a secret.
 */
export function loadServerConfig(
  environment: Readonly<Record<string, string | undefined>>,
): ServerConfig {
  // A file of a secret that nobody read would leave its secret unset in
  // silence, and the operator API or the object store would then be off.
  // Every caller reads the files through `loadProtectedEnvironment` first.
  const unread = Object.entries(protectedFiles).filter(
    ([name, file]) => isSet(environment[file]) && !isSet(environment[name]),
  );
  if (unread.length > 0)
    throw new Error(
      `Tidy Notebook: ${unread.map(([, file]) => file).join(', ')} names a file that was not read. Read the environment through loadProtectedEnvironment first.`,
    );
  const removed = removedVariables.flatMap(([name, advice]) => {
    const value = environment[name];
    return value === undefined || value === '' ? [] : [`${name}: ${advice}`];
  });
  if (removed.length > 0) throw new ConfigError(removed);
  // The adapter read these settings before the server loaded. Reading them
  // again keeps one refusal for a wrong value, also in a process that did
  // not preload the adapter.
  let browserErrors: BrowserErrorSettings | null;
  try {
    readSentrySettings(environment);
    browserErrors = readBrowserErrorSettings(environment);
  } catch (error) {
    if (error instanceof SentrySettingsError)
      throw new ConfigError(error.issues);
    throw error;
  }
  const raw: Record<string, string> = { TIDYNOTEBOOK_LOG_LEVEL: 'info' };
  for (const name of [...variables, ...optionalVariables]) {
    const value = environment[name];
    if (value !== undefined && value !== '') raw[name] = value;
  }
  if (!validate(raw))
    throw new ConfigError(
      describeIssues(validate.errors).map(
        (issue) => `${issue.path}: ${issue.message}`,
      ),
    );
  const mail = readMail(raw);
  if (!mail.ok) throw new ConfigError(mail.issues);
  const served = readServedOrigins(
    raw.TIDYNOTEBOOK_ORIGIN,
    raw.TIDYNOTEBOOK_ADDITIONAL_ORIGINS,
    raw.TIDYNOTEBOOK_PUBLISHED_ORIGIN,
  );
  if (!served.ok) throw new ConfigError(served.issues);
  const canonical = served.origins[0]?.origin;
  if (canonical === undefined)
    throw new ConfigError([
      'TIDYNOTEBOOK_ORIGIN: name the origin of this installation.',
    ]);
  const mcpOrigin =
    raw.TIDYNOTEBOOK_MCP_ORIGIN === undefined
      ? null
      : readOrigin(raw.TIDYNOTEBOOK_MCP_ORIGIN);
  if (raw.TIDYNOTEBOOK_MCP_ORIGIN !== undefined && mcpOrigin === null)
    throw new ConfigError([
      'TIDYNOTEBOOK_MCP_ORIGIN: name one full origin with no path or query.',
    ]);
  if (
    mcpOrigin !== null &&
    served.origins.some(
      (entry) =>
        entry.role === 'published' &&
        new URL(entry.origin).hostname === new URL(mcpOrigin).hostname,
    )
  )
    throw new ConfigError([
      'TIDYNOTEBOOK_MCP_ORIGIN: use a host that is not the published host.',
    ]);
  const trusted = readTrustedProxies(raw.TIDYNOTEBOOK_TRUSTED_PROXIES);
  if (!trusted.ok) throw new ConfigError(trusted.issues);
  const edgeProof = readEdgeProof(
    raw.TIDYNOTEBOOK_EDGE_PROOF_SECRETS,
    secretSource(environment, 'TIDYNOTEBOOK_EDGE_PROOF_SECRETS'),
  );
  if (!edgeProof.ok) throw new ConfigError([edgeProof.issue]);
  const listen = {
    host: raw.TIDYNOTEBOOK_HOST ?? defaultListenHost,
    port:
      raw.TIDYNOTEBOOK_PORT === undefined
        ? defaultListenPort
        : Number(raw.TIDYNOTEBOOK_PORT),
  };
  const shutdown = {
    gracePeriodMs:
      raw.TIDYNOTEBOOK_SHUTDOWN_GRACE_MS === undefined
        ? defaultShutdownGraceMs
        : Number(raw.TIDYNOTEBOOK_SHUTDOWN_GRACE_MS),
    deadlineMs:
      raw.TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS === undefined
        ? defaultShutdownDeadlineMs
        : Number(raw.TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS),
  };
  const operatorListen =
    raw.TIDYNOTEBOOK_OPERATOR_PORT === undefined
      ? null
      : { host: listen.host, port: Number(raw.TIDYNOTEBOOK_OPERATOR_PORT) };
  const partial: string[] = [];
  if (listen.port > highestPort)
    partial.push('TIDYNOTEBOOK_PORT: name a port between 1 and 65535.');
  if (operatorListen !== null && operatorListen.port > highestPort)
    partial.push(
      'TIDYNOTEBOOK_OPERATOR_PORT: name a port between 1 and 65535.',
    );
  if (operatorListen !== null && operatorListen.port === listen.port)
    partial.push(
      'TIDYNOTEBOOK_OPERATOR_PORT: name a port other than TIDYNOTEBOOK_PORT, so that the operator API has a listener of its own.',
    );
  // The public port of the origin was the listening port before decision 0042.
  // A deployment that named one and no listening port would move from that
  // port to 3000 in silence, so it stops here instead and reads which value
  // states the listening port now.
  if (raw.TIDYNOTEBOOK_PORT === undefined && new URL(canonical).port !== '')
    partial.push(
      'TIDYNOTEBOOK_PORT: name the port that this server listens on. TIDYNOTEBOOK_ORIGIN names the public address of this installation, and a proxy in front of the server can publish it on another port.',
    );
  if (shutdown.deadlineMs <= shutdown.gracePeriodMs)
    partial.push(
      'TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS: the stop deadline must be longer than TIDYNOTEBOOK_SHUTDOWN_GRACE_MS.',
    );
  const requestTimeoutMs = Number(raw.TIDYNOTEBOOK_REQUEST_TIMEOUT_MS);
  const uploadIdleTimeoutMs =
    raw.TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS === undefined
      ? defaultUploadIdleTimeoutMs
      : Number(raw.TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS);
  if (uploadIdleTimeoutMs >= requestTimeoutMs)
    partial.push(
      'TIDYNOTEBOOK_UPLOAD_IDLE_TIMEOUT_MS: the idle bound of an upload must be shorter than TIDYNOTEBOOK_REQUEST_TIMEOUT_MS. The request bound covers the whole body, so an idle bound that is not shorter never applies.',
    );
  if (raw.TIDYNOTEBOOK_AUTH_DATABASE_URL === raw.TIDYNOTEBOOK_DATABASE_URL)
    partial.push(
      'TIDYNOTEBOOK_AUTH_DATABASE_URL: the identity connection must use its own role, not the runtime role.',
    );
  partial.push(
    ...developmentPasswordIssues(raw, [
      listen.host,
      ...served.origins.map((entry) => new URL(entry.origin).hostname),
      ...(mcpOrigin === null ? [] : [new URL(mcpOrigin).hostname]),
    ]),
  );
  if (partial.length > 0) throw new ConfigError(partial);
  const accountPortal = readAccountPortal(raw.TIDYNOTEBOOK_ACCOUNT_PORTAL_URL);
  const notifications = readNotificationSettings(raw);
  if (!notifications.ok) throw new ConfigError([notifications.issue]);
  const operatorToken = readOperatorToken(
    raw.TIDYNOTEBOOK_OPERATOR_TOKEN,
    secretSource(environment, 'TIDYNOTEBOOK_OPERATOR_TOKEN'),
  );
  // The portal gives each handoff token back to the operator API, so a
  // portal with the API off could never unlock an account (record 0190).
  if (accountPortal !== null && operatorToken === null)
    throw new ConfigError([
      'TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: the portal needs the operator API to unlock an account. Set TIDYNOTEBOOK_OPERATOR_TOKEN or TIDYNOTEBOOK_OPERATOR_TOKEN_FILE too, or remove TIDYNOTEBOOK_ACCOUNT_PORTAL_URL.',
    ]);
  const hostedPlanDisplay = raw.TIDYNOTEBOOK_HOSTED_PLAN_DISPLAY === 'true';
  if (hostedPlanDisplay && accountPortal === null)
    throw new ConfigError([
      'TIDYNOTEBOOK_HOSTED_PLAN_DISPLAY: the hosted plan display needs TIDYNOTEBOOK_ACCOUNT_PORTAL_URL.',
    ]);
  const analytics = readAnalyticsConfig(
    raw,
    {
      projectKey: secretSource(
        environment,
        'TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY',
      ),
      idKey: secretSource(environment, 'TIDYNOTEBOOK_ANALYTICS_ID_KEY'),
    },
    served.origins.map((entry) => entry.origin),
  );
  if (!analytics.ok) throw new ConfigError([...analytics.issues]);
  const turnstile = readTurnstileConfig(
    raw,
    secretSource(environment, 'TIDYNOTEBOOK_TURNSTILE_SECRET_KEY'),
  );
  if (!turnstile.ok) throw new ConfigError([...turnstile.issues]);
  const google = readGoogleConfig(
    raw,
    secretSource(environment, 'TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET'),
  );
  if (!google.ok) throw new ConfigError([...google.issues]);
  const rateLimit: RouteLimit = {
    windowSeconds:
      raw.TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S === undefined
        ? 60
        : Number(raw.TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S),
    max:
      raw.TIDYNOTEBOOK_RATE_LIMIT_MAX === undefined
        ? 100
        : Number(raw.TIDYNOTEBOOK_RATE_LIMIT_MAX),
  };
  const legal = readLegalDocuments(raw, canonical);
  const registrationPolicy = readRegistrationPolicy(
    raw,
    mail.mail,
    legal.legalDocuments,
  );
  return {
    origin: canonical,
    mailSupportUrl: readMailSupportUrl(raw.TIDYNOTEBOOK_MAIL_SUPPORT_URL),
    mcpOrigin,
    openaiAppsChallenge: raw.TIDYNOTEBOOK_OPENAI_APPS_CHALLENGE ?? null,
    databaseUrl: raw.TIDYNOTEBOOK_DATABASE_URL,
    authDatabaseUrl: raw.TIDYNOTEBOOK_AUTH_DATABASE_URL,
    storageRoot: raw.TIDYNOTEBOOK_STORAGE_ROOT,
    objectStore: readObjectStore(raw, environment),
    archiveIntakeV2: raw.TIDYNOTEBOOK_ARCHIVE_INTAKE_V2 !== 'off',
    archiveInactivityCleanup:
      raw.TIDYNOTEBOOK_ARCHIVE_INACTIVITY_CLEANUP === 'on',
    authSecret: raw.TIDYNOTEBOOK_AUTH_SECRET,
    notifications: notifications.value,
    servedOrigins: withMcpOrigin(served.origins, mcpOrigin),
    listen,
    trustedProxies: trusted.proxies,
    operatorListen,
    edgeGate: {
      proof: edgeProof.proof,
      operatorListener: operatorListen !== null,
    },
    logLevel: isLogLevel(raw.TIDYNOTEBOOK_LOG_LEVEL)
      ? raw.TIDYNOTEBOOK_LOG_LEVEL
      : 'info',
    limits: {
      bodyBytes: Number(raw.TIDYNOTEBOOK_MAX_BODY_BYTES),
      attachmentBytes,
      uploadBodyBytes: attachmentBytes + multipartEnvelopeBytes,
      archiveBytes,
      importPartBytes,
      headerBytes: Number(raw.TIDYNOTEBOOK_MAX_HEADER_BYTES),
      requestTimeoutMs,
      uploadIdleTimeoutMs,
    },
    rateLimit: {
      ...rateLimit,
      routes: readRouteLimits(raw, rateLimit),
      // A client sends one batch each ten seconds, so 30 in a minute leaves
      // room for a few tabs of one address.
      ingestMax:
        raw.TIDYNOTEBOOK_INGEST_RATE_LIMIT_MAX === undefined
          ? 30
          : Number(raw.TIDYNOTEBOOK_INGEST_RATE_LIMIT_MAX),
    },
    mail: mail.mail,
    sessionMaxAgeSeconds:
      raw.TIDYNOTEBOOK_SESSION_MAX_AGE_S === undefined
        ? 60 * 60 * 24 * 7
        : Number(raw.TIDYNOTEBOOK_SESSION_MAX_AGE_S),
    shutdown,
    accounts: readAccounts(raw),
    disableScheduledAccountRemoval:
      raw.TIDYNOTEBOOK_DISABLE_SCHEDULED_ACCOUNT_REMOVAL === 'true',
    breachCheck: raw.TIDYNOTEBOOK_BREACH_CHECK !== 'off',
    turnstile: turnstile.config,
    google: google.config,
    browserErrors,
    operatorToken,
    setupCode: readSetupCode(
      raw.TIDYNOTEBOOK_SETUP_CODE,
      secretSource(environment, 'TIDYNOTEBOOK_SETUP_CODE'),
    ),
    hostedPlanWriterIdentity: {
      replicaId: hostedWriterIdentifier(environment['RAILWAY_REPLICA_ID']),
      deploymentId: hostedWriterIdentifier(
        environment['RAILWAY_DEPLOYMENT_ID'],
      ),
      buildCommit: /^[a-f0-9]{40}$/.test(
        environment['TIDYNOTEBOOK_BUILD_COMMIT'] ?? '',
      )
        ? (environment['TIDYNOTEBOOK_BUILD_COMMIT'] ?? null)
        : null,
    },
    accountPortal,
    hostedPlanDisplay,
    registrationPolicy,
    usageCaps: readUsageCaps(raw),
    analytics: analytics.config,
    ...legal,
  };
}

/** One attempt limit: a maximum count in a window of seconds. */
export type RouteLimit = {
  readonly windowSeconds: number;
  readonly max: number;
};

/** The attempt limits of single routes that a stranger can reach. */
export type RouteLimits = {
  /** A sign-up, its challenge and its verification, by client address. */
  readonly signUp: RouteLimit;
  /** A sign-in, by client address. */
  readonly signIn: RouteLimit;
  /**
   * A sign-in, by the address of the account that it names, from every
   * client address together. `null` sets no such limit, which is the
   * default, because no such limit was there before.
   */
  readonly signInAccount: RouteLimit | null;
  /** A request for a password reset message, by client address. */
  readonly passwordReset: RouteLimit;
  /**
   * The messages that a person with no session causes to one address: a
   * verification link, a repeated sign-up and a password reset (record
   * 0141).
   */
  readonly addressMail: RouteLimit;
};

/** The settings of each route limit, as `[maximum, window]`. */
export const routeLimitVariables = {
  signUp: [
    'TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_MAX',
    'TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_WINDOW_S',
  ],
  signIn: [
    'TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_MAX',
    'TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_WINDOW_S',
  ],
  signInAccount: [
    'TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_MAX',
    'TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_WINDOW_S',
  ],
  passwordReset: [
    'TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_MAX',
    'TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_WINDOW_S',
  ],
  addressMail: [
    'TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_MAX',
    'TIDYNOTEBOOK_ADDRESS_MAIL_LIMIT_WINDOW_S',
  ],
} as const satisfies Record<keyof RouteLimits, readonly [string, string]>;

/** How many messages one address takes in an hour by default (record 0141). */
const defaultAddressMail: RouteLimit = { windowSeconds: 60 * 60, max: 3 };

/** Reads the route limits. An unset value takes the value of `fallback`. */
function readRouteLimits(
  raw: Readonly<Record<string, string | undefined>>,
  fallback: RouteLimit,
): RouteLimits {
  const limit = (
    [maxName, windowName]: readonly [string, string],
    base: RouteLimit,
  ): RouteLimit => ({
    max: raw[maxName] === undefined ? base.max : Number(raw[maxName]),
    windowSeconds:
      raw[windowName] === undefined
        ? base.windowSeconds
        : Number(raw[windowName]),
  });
  return {
    signUp: limit(routeLimitVariables.signUp, fallback),
    signIn: limit(routeLimitVariables.signIn, fallback),
    signInAccount:
      raw[routeLimitVariables.signInAccount[0]] === undefined
        ? null
        : limit(routeLimitVariables.signInAccount, fallback),
    passwordReset: limit(routeLimitVariables.passwordReset, fallback),
    addressMail: limit(routeLimitVariables.addressMail, defaultAddressMail),
  };
}

/** What a missing part of the open policy names (records 0114, 0191). */
const openPolicyIssues: Readonly<Record<OpenRegistrationPart, string>> = {
  mail: 'TIDYNOTEBOOK_REGISTRATION_POLICY: the open policy needs a mail server in the environment, so a sign-up can prove its address. Set TIDYNOTEBOOK_SMTP_URL or the TIDYNOTEBOOK_SMTP_HOST fields, or set TIDYNOTEBOOK_REGISTRATION_POLICY to invitation.',
  'legal-documents':
    'TIDYNOTEBOOK_REGISTRATION_POLICY: the open policy needs the terms and the privacy notice in the environment. Set the TIDYNOTEBOOK_TERMS_ and TIDYNOTEBOOK_PRIVACY_ variables, or set TIDYNOTEBOOK_REGISTRATION_POLICY to invitation.',
};

/**
 * The registration policy of the environment, or `null` (record 0206).
 *
 * The open policy needs every part that records 0114 and 0191 name, and the
 * environment must name each one, so the whole open set has one source and
 * no change in the application can remove a part of it. A missing part stops
 * startup. Each message names the variable and never its value.
 */
function readRegistrationPolicy(
  raw: RawConfig,
  mail: MailConfig | null,
  legalDocuments: LegalDocuments | null,
): RegistrationPolicy | null {
  const policy = registrationPolicies.find(
    (entry) => entry === raw.TIDYNOTEBOOK_REGISTRATION_POLICY,
  );
  if (policy === undefined) return null;
  if (policy === 'invitation') return policy;
  const missing = openRegistrationMissing({
    mail: mail !== null,
    legalDocuments: legalDocuments !== null,
  });
  if (missing.length > 0)
    throw new ConfigError(missing.map((part) => openPolicyIssues[part]));
  return policy;
}

/**
 * The caps of the installation for one month (record 0193). Each is a whole
 * number above zero that a JSON number carries, and an empty value is no cap.
 */
function readUsageCaps(raw: RawConfig): UsageCaps {
  const issues: string[] = [];
  const read = (name: (typeof capVariables)[number]): number | null => {
    const value = raw[name];
    if (value === undefined) return null;
    const cap = Number(value);
    if (Number.isSafeInteger(cap)) return cap;
    issues.push(
      `${name}: name at most ${String(Number.MAX_SAFE_INTEGER)}, or leave it empty for no cap.`,
    );
    return null;
  };
  const caps = {
    publishedTransferBytes: read('TIDYNOTEBOOK_PUBLISHED_TRANSFER_CAP_BYTES'),
    downloadBytes: read('TIDYNOTEBOOK_DOWNLOAD_CAP_BYTES'),
    objectWrites: read('TIDYNOTEBOOK_OBJECT_WRITE_CAP'),
    objectReads: read('TIDYNOTEBOOK_OBJECT_READ_CAP'),
  };
  if (issues.length > 0) throw new ConfigError(issues);
  return caps;
}

/** The four caps of a month, in the order of the guide. */
const capVariables = [
  'TIDYNOTEBOOK_PUBLISHED_TRANSFER_CAP_BYTES',
  'TIDYNOTEBOOK_DOWNLOAD_CAP_BYTES',
  'TIDYNOTEBOOK_OBJECT_WRITE_CAP',
  'TIDYNOTEBOOK_OBJECT_READ_CAP',
] as const;

/** The settings of an S3 store that are not secret, in the order of the guide. */
const s3Settings = [
  'TIDYNOTEBOOK_S3_BUCKET',
  'TIDYNOTEBOOK_S3_REGION',
  'TIDYNOTEBOOK_S3_ENDPOINT',
] as const;

/** The key pair of an S3 store, each a secret (record 0207). */
const s3Secrets = [
  'TIDYNOTEBOOK_S3_ACCESS_KEY_ID',
  'TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY',
] as const;

/**
 * The object store of the environment (record 0192).
 *
 * The file store is the default and needs nothing more. An S3 store needs
 * its bucket, its region and its key pair, and names its endpoint unless it
 * is AWS itself. A setting of an S3 store beside the file store stops
 * startup, because the operator meant one of the two and the server cannot
 * tell which. A message about a key names the variable that the operator
 * set, the key or its file, and never the key.
 */
function readObjectStore(
  raw: RawConfig,
  environment: Readonly<Record<string, string | undefined>>,
): ObjectStoreConfig {
  if (raw.TIDYNOTEBOOK_OBJECT_STORE !== 's3') {
    const named = [
      ...s3Settings.filter((name) => raw[name] !== undefined),
      ...s3Secrets
        .filter((name) => raw[name] !== undefined)
        .map((name) => secretSource(environment, name)),
    ];
    if (named.length > 0)
      throw new ConfigError(
        named.map(
          (name) =>
            `${name}: set TIDYNOTEBOOK_OBJECT_STORE to s3 to use an S3 compatible store, or remove ${name}.`,
        ),
      );
    return { kind: 'filesystem' };
  }
  const {
    TIDYNOTEBOOK_S3_BUCKET: bucket,
    TIDYNOTEBOOK_S3_REGION: region,
    TIDYNOTEBOOK_S3_ACCESS_KEY_ID: accessKeyId,
    TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY: secretAccessKey,
  } = raw;
  if (
    bucket === undefined ||
    region === undefined ||
    accessKeyId === undefined ||
    secretAccessKey === undefined
  )
    throw new ConfigError([
      ...s3Settings
        .filter(
          (name) =>
            name !== 'TIDYNOTEBOOK_S3_ENDPOINT' && raw[name] === undefined,
        )
        .map((name) => `${name}: an S3 compatible store needs it.`),
      ...s3Secrets
        .filter((name) => raw[name] === undefined)
        .map(
          (name) =>
            `${name}: an S3 compatible store needs it. Set ${name} or ${protectedFiles[name]}.`,
        ),
    ]);
  return {
    kind: 's3',
    bucket,
    region,
    endpoint: raw.TIDYNOTEBOOK_S3_ENDPOINT ?? null,
    accessKeyId,
    secretAccessKey,
  };
}

/** The settings that open the object store of a configuration. */
export function objectStoreSettings(
  config: Pick<ServerConfig, 'objectStore' | 'storageRoot'>,
): ObjectStoreSettings {
  const store = config.objectStore;
  if (store.kind === 'filesystem')
    return { kind: 'filesystem', root: config.storageRoot };
  return {
    kind: 's3',
    bucket: store.bucket,
    region: store.region,
    endpoint: store.endpoint,
    accessKeyId: store.accessKeyId,
    secretAccessKey: store.secretAccessKey,
  };
}

/** The separate variables of the mail server, in the order of a message. */
const mailFieldVariables = [
  'TIDYNOTEBOOK_SMTP_HOST',
  'TIDYNOTEBOOK_SMTP_PORT',
  'TIDYNOTEBOOK_SMTP_SECURITY',
  'TIDYNOTEBOOK_SMTP_USERNAME',
  'TIDYNOTEBOOK_SMTP_PASSWORD',
] as const;

/** What each refused field of the mail server names. */
const mailFieldIssues: Readonly<Record<MailSettingsProblem, string>> = {
  host: 'TIDYNOTEBOOK_SMTP_HOST: name the host of the mail server, with no scheme and no port.',
  port: 'TIDYNOTEBOOK_SMTP_PORT: name a port between 1 and 65535.',
  security: `TIDYNOTEBOOK_SMTP_SECURITY: name one of ${mailSecurities.join(', ')}.`,
  username:
    'TIDYNOTEBOOK_SMTP_USERNAME: the user name holds a character that a mail server cannot take.',
  password:
    'TIDYNOTEBOOK_SMTP_PASSWORD: the password holds a character that a mail server cannot take.',
  sender: `TIDYNOTEBOOK_MAIL_FROM: name one address, or a name and an address, for example ${productName} <no-reply@example.com>.`,
};

/**
 * The mail transport of the environment, from one URL or from the fields.
 *
 * The fields pass the same rule as the mail settings of the application
 * (record 0148), so one transport reads the same in either place. Every
 * message names the variable and never repeats its value.
 */
function readMail(
  raw: Partial<Record<(typeof optionalVariables)[number], string>>,
):
  | { readonly ok: true; readonly mail: MailConfig | null }
  | { readonly ok: false; readonly issues: readonly string[] } {
  const named = mailFieldVariables.filter((name) => raw[name] !== undefined);
  const from = raw.TIDYNOTEBOOK_MAIL_FROM;
  if (raw.TIDYNOTEBOOK_SMTP_URL !== undefined) {
    if (named.length > 0)
      return {
        ok: false,
        issues: [
          `TIDYNOTEBOOK_SMTP_URL: set the mail server as one URL or as separate fields, not both. Remove TIDYNOTEBOOK_SMTP_URL or ${named.join(', ')}.`,
        ],
      };
    if (from === undefined)
      return {
        ok: false,
        issues: [
          'TIDYNOTEBOOK_MAIL_FROM: a mail transport also needs a sender address.',
        ],
      };
    return {
      ok: true,
      mail: { kind: 'url', smtpUrl: raw.TIDYNOTEBOOK_SMTP_URL, from },
    };
  }
  if (named.length === 0) return { ok: true, mail: null };
  const issues: string[] = [];
  if (raw.TIDYNOTEBOOK_SMTP_HOST === undefined)
    issues.push('TIDYNOTEBOOK_SMTP_HOST: a mail server needs a host.');
  if (raw.TIDYNOTEBOOK_SMTP_PORT === undefined)
    issues.push('TIDYNOTEBOOK_SMTP_PORT: a mail server needs a port.');
  if (raw.TIDYNOTEBOOK_SMTP_SECURITY === undefined)
    issues.push(
      `TIDYNOTEBOOK_SMTP_SECURITY: a mail server needs a security mode, one of ${mailSecurities.join(', ')}.`,
    );
  // A password with no user name signs in as nobody, and a user name with
  // no password fails at the first message. Both stop here instead.
  if (
    raw.TIDYNOTEBOOK_SMTP_USERNAME !== undefined &&
    raw.TIDYNOTEBOOK_SMTP_PASSWORD === undefined
  )
    issues.push(
      'TIDYNOTEBOOK_SMTP_PASSWORD: a user name also needs a password. Set TIDYNOTEBOOK_SMTP_PASSWORD or TIDYNOTEBOOK_SMTP_PASSWORD_FILE.',
    );
  if (
    raw.TIDYNOTEBOOK_SMTP_PASSWORD !== undefined &&
    raw.TIDYNOTEBOOK_SMTP_USERNAME === undefined
  )
    issues.push(
      'TIDYNOTEBOOK_SMTP_USERNAME: a password also needs a user name.',
    );
  if (from === undefined)
    issues.push(
      'TIDYNOTEBOOK_MAIL_FROM: a mail transport also needs a sender address.',
    );
  if (issues.length > 0) return { ok: false, issues };
  const read = readMailSettings({
    host: raw.TIDYNOTEBOOK_SMTP_HOST ?? '',
    port: Number(raw.TIDYNOTEBOOK_SMTP_PORT),
    security: raw.TIDYNOTEBOOK_SMTP_SECURITY ?? '',
    username: raw.TIDYNOTEBOOK_SMTP_USERNAME ?? null,
    password: raw.TIDYNOTEBOOK_SMTP_PASSWORD ?? null,
    sender: from ?? '',
  });
  if (!read.ok) return { ok: false, issues: [mailFieldIssues[read.problem]] };
  return { ok: true, mail: { kind: 'fields', fields: read.value } };
}

/**
 * The account portal of the operator, or `null` (record 0190).
 *
 * A path joins it as text, so it is a full http or https address with no
 * query, no fragment, no user and no final slash. Any other value stops
 * startup rather than sending a person to an address that nobody named.
 */
function readAccountPortal(value: string | undefined): string | null {
  if (value === undefined) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError([
      'TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: name a full http or https address.',
    ]);
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.search !== '' ||
    url.hash !== '' ||
    url.username !== '' ||
    url.password !== ''
  )
    throw new ConfigError([
      'TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: name a full http or https address with no query, no fragment and no user, for example https://billing.example.com.',
    ]);
  return url.href.replace(/\/+$/, '');
}

/** The shortest operator token that the server takes. */
export const minOperatorTokenLength = 32;

/**
 * The one secret of the operator API (record 0190), or `null` when the
 * environment names none.
 *
 * It comes from the variable or from its file (record 0207), and a file
 * loses the space around its value. A value shorter than 32 characters and a
 * value with a space or a control character inside it stop startup, so the
 * API never opens with a guessable or a broken secret. `source` is the
 * variable that the operator set, and the error never repeats the value.
 */
function readOperatorToken(
  value: string | undefined,
  source: string,
): string | null {
  if (value === undefined) return null;
  if (value.length < minOperatorTokenLength || value.length > 512)
    throw new ConfigError([
      `${source}: the operator secret must have ${String(minOperatorTokenLength)} to 512 characters.`,
    ]);
  if (!/^[\x21-\x7e]+$/.test(value))
    throw new ConfigError([
      `${source}: the operator secret must hold no space and no control character.`,
    ]);
  return value;
}

/** The shortest setup code: 64 bits, against a guess under the rate limit. */
const minSetupCodeLength = 16;

function readSetupCode(
  value: string | undefined,
  source: string,
): string | null {
  if (value === undefined) return null;
  if (
    value.length < minSetupCodeLength ||
    value.length > 256 ||
    !/^[\x21-\x7e]+$/.test(value)
  )
    throw new ConfigError([
      `${source}: the setup code must have ${String(minSetupCodeLength)} to 256 characters, with no space and no control character.`,
    ]);
  return value;
}

/** The address of one document: a full http or https URL, or `null`. */
function documentUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export { legalDocumentNames, type LegalDocumentName } from '@tidynotebook/core';

/** The Markdown file of each served legal document, or `null`. */
export type LegalFiles = Readonly<Record<LegalDocumentName, string | null>>;

/** The path of the page of one served legal document (record 0140). */
export function legalDocumentPath(name: LegalDocumentName): string {
  return `/legal/${name}`;
}

/** The three variables of one legal document. */
const legalVariables = {
  terms: {
    url: 'TIDYNOTEBOOK_TERMS_URL',
    file: 'TIDYNOTEBOOK_TERMS_FILE',
    version: 'TIDYNOTEBOOK_TERMS_VERSION',
  },
  privacy: {
    url: 'TIDYNOTEBOOK_PRIVACY_URL',
    file: 'TIDYNOTEBOOK_PRIVACY_FILE',
    version: 'TIDYNOTEBOOK_PRIVACY_VERSION',
  },
} as const;

/**
 * The legal documents of the installation (records 0120 and 0140).
 *
 * Each document comes with its version and exactly one source: an external
 * address, or a Markdown file that this server serves on the canonical
 * origin. The two documents come together or not at all, so no installation
 * asks for consent to one document alone, to a document with no address, or
 * to a document with no version.
 */
function readLegalDocuments(
  raw: RawConfig,
  canonical: string,
): Pick<ServerConfig, 'legalDocuments' | 'legalFiles'> {
  const named = legalDocumentNames.flatMap((name) =>
    Object.values(legalVariables[name]).filter(
      (variable) => raw[variable] !== undefined,
    ),
  );
  if (named.length === 0)
    return {
      legalDocuments: null,
      legalFiles: { terms: null, privacy: null },
    };
  const issues: string[] = [];
  const read = (name: LegalDocumentName) => {
    const variables = legalVariables[name];
    const address = raw[variables.url];
    const file = raw[variables.file];
    const version = raw[variables.version];
    if (address !== undefined && file !== undefined)
      issues.push(
        `${variables.file}: name the document by ${variables.url} or by ${variables.file}, not both.`,
      );
    if ((address === undefined && file === undefined) || version === undefined)
      issues.push(
        `${variables.version}: name the terms and the privacy notice, each with an address or a file and a version, or name none of them.`,
      );
    const url =
      address === undefined
        ? `${canonical}${legalDocumentPath(name)}`
        : documentUrl(address);
    if (url === null)
      issues.push(`${variables.url}: name a full http or https address.`);
    return {
      document: { url: url ?? '', version: version ?? '' },
      file: address === undefined ? (file ?? null) : null,
    };
  };
  const terms = read('terms');
  const privacy = read('privacy');
  if (issues.length > 0) throw new ConfigError([...new Set(issues)]);
  return {
    legalDocuments: { terms: terms.document, privacy: privacy.document },
    legalFiles: { terms: terms.file, privacy: privacy.file },
  };
}

/** The Markdown text of each served legal document, or `null`. */
export type LegalTexts = Readonly<Record<LegalDocumentName, string | null>>;

/** The largest legal document that this server reads. */
export const maxLegalDocumentBytes = maxLegalTextBytes;

export { templateBlanks } from '@tidynotebook/core';

/**
 * Reads the Markdown file of each served legal document (record 0140).
 *
 * A file that cannot be read, an empty file, a file past the bound and a file
 * that still holds a blank of the template all stop startup, so a person never
 * reads a document that the operator did not finish.
 */
export async function loadLegalTexts(
  config: Pick<ServerConfig, 'legalFiles'>,
): Promise<LegalTexts> {
  const issues: string[] = [];
  const read = async (name: LegalDocumentName): Promise<string | null> => {
    const path = config.legalFiles[name];
    if (path === null) return null;
    const variable = legalVariables[name].file;
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch {
      issues.push(`${variable}: the file cannot be read.`);
      return null;
    }
    if (Buffer.byteLength(text, 'utf8') > maxLegalDocumentBytes) {
      issues.push(
        `${variable}: the file is larger than ${String(maxLegalDocumentBytes / 1024)} KiB.`,
      );
      return null;
    }
    if (text.trim() === '') {
      issues.push(`${variable}: the file is empty.`);
      return null;
    }
    const blanks = templateBlanks(text);
    if (blanks.length > 0)
      issues.push(
        `${variable}: fill each blank of the template first. The file still holds ${blanks.join(', ')}.`,
      );
    return text;
  };
  const terms = await read('terms');
  const privacy = await read('privacy');
  if (issues.length > 0) throw new ConfigError(issues);
  return { terms, privacy };
}

/**
 * The account settings of the configuration, with their bounds.
 *
 * The largest limit is the largest integer that a JSON answer carries without
 * loss, and the longest invitation lasts one year.
 */
function readAccounts(raw: RawConfig): ServerConfig['accounts'] {
  const limitBytes =
    raw.TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES === undefined
      ? defaultAccountLimitBytes
      : BigInt(raw.TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES);
  const invitationLifetimeHours =
    raw.TIDYNOTEBOOK_INVITATION_LIFETIME_HOURS === undefined
      ? defaultInvitationLifetimeHours
      : Number(raw.TIDYNOTEBOOK_INVITATION_LIFETIME_HOURS);
  const pendingHours =
    raw.TIDYNOTEBOOK_PENDING_ACCOUNT_HOURS === undefined
      ? defaultPendingAccountHours
      : Number(raw.TIDYNOTEBOOK_PENDING_ACCOUNT_HOURS);
  const proofDifficulty =
    raw.TIDYNOTEBOOK_SIGNUP_DIFFICULTY === undefined
      ? defaultProofDifficulty
      : Number(raw.TIDYNOTEBOOK_SIGNUP_DIFFICULTY);
  const issues: string[] = [];
  if (
    proofDifficulty < minProofDifficulty ||
    proofDifficulty > maxProofDifficulty
  )
    issues.push(
      `TIDYNOTEBOOK_SIGNUP_DIFFICULTY: name a number from ${String(minProofDifficulty)} to ${String(maxProofDifficulty)}.`,
    );
  if (limitBytes > maxAccountLimitBytes)
    issues.push(
      `TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES: name at most ${maxAccountLimitBytes.toString()} bytes.`,
    );
  if (invitationLifetimeHours > maxInvitationLifetimeHours)
    issues.push(
      `TIDYNOTEBOOK_INVITATION_LIFETIME_HOURS: name at most ${String(maxInvitationLifetimeHours)} hours.`,
    );
  if (pendingHours > maxPendingAccountHours)
    issues.push(
      `TIDYNOTEBOOK_PENDING_ACCOUNT_HOURS: name at most ${String(maxPendingAccountHours)} hours.`,
    );
  // The controls of a new account (record 0189). With no setting a new
  // account is active and has no removal time, as before. Only a locked
  // account has a removal time, so a time with no locked standing stops
  // startup rather than doing nothing.
  const standing =
    raw.TIDYNOTEBOOK_NEW_ACCOUNT_STANDING === 'locked' ? 'locked' : 'active';
  const removeAfterDays =
    raw.TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER === undefined
      ? null
      : Number(raw.TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER.slice(0, -1));
  const initialLimit = (
    name:
      | 'TEXT_LIMIT_BYTES'
      | 'PUBLISHED_TRANSFER_LIMIT_BYTES'
      | 'DOWNLOAD_LIMIT_BYTES',
  ): bigint | null => {
    const value = raw[`TIDYNOTEBOOK_NEW_ACCOUNT_${name}`];
    if (value === undefined) return null;
    const limit = BigInt(value);
    if (limit > maxAccountLimitBytes)
      issues.push(
        `TIDYNOTEBOOK_NEW_ACCOUNT_${name}: name at most ${maxAccountLimitBytes.toString()} bytes.`,
      );
    return limit;
  };
  const textLimitBytes = initialLimit('TEXT_LIMIT_BYTES');
  const publishedTransferLimitBytes = initialLimit(
    'PUBLISHED_TRANSFER_LIMIT_BYTES',
  );
  const downloadLimitBytes = initialLimit('DOWNLOAD_LIMIT_BYTES');
  const trialSeconds =
    raw.TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS === undefined
      ? null
      : Number(raw.TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS);
  if (
    trialSeconds !== null &&
    (standing !== 'active' ||
      trialSeconds > maxRemoveAfterDays * 86400 ||
      (removeAfterDays !== null && removeAfterDays * 86400 <= trialSeconds))
  )
    issues.push(
      'TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: use active standing and a removal deadline after the trial.',
    );
  if (
    removeAfterDays !== null &&
    standing !== 'locked' &&
    trialSeconds === null
  )
    issues.push(
      'TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: only a locked account has a removal time. Set TIDYNOTEBOOK_NEW_ACCOUNT_STANDING to locked, or remove this setting.',
    );
  if (removeAfterDays !== null && removeAfterDays > maxRemoveAfterDays)
    issues.push(
      `TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: name at most ${String(maxRemoveAfterDays)} days, for example 30d.`,
    );
  let planLimits: unknown = null;
  if (raw.TIDYNOTEBOOK_NEW_ACCOUNT_PLAN_LIMITS !== undefined) {
    try {
      planLimits = JSON.parse(raw.TIDYNOTEBOOK_NEW_ACCOUNT_PLAN_LIMITS);
    } catch {
      planLimits = undefined;
    }
  }
  if (planLimits !== null && !isAccountPlanLimits(planLimits)) {
    throw new ConfigError([
      'TIDYNOTEBOOK_NEW_ACCOUNT_PLAN_LIMITS: use a JSON object with valid plan limits.',
    ]);
  }
  if (issues.length > 0) throw new ConfigError(issues);
  return {
    planLimits,
    limitBytes,
    standing,
    trialSeconds,
    textLimitBytes,
    publishedTransferLimitBytes,
    downloadLimitBytes,
    features: {
      teams: raw.TIDYNOTEBOOK_NEW_ACCOUNT_TEAMS !== 'false',
      collaboration: raw.TIDYNOTEBOOK_NEW_ACCOUNT_COLLABORATION !== 'false',
    },
    removeAfterSeconds:
      removeAfterDays === null ? null : removeAfterDays * 24 * 60 * 60,
    invitationLifetimeHours,
    pendingHours,
    proofDifficulty,
  };
}

/** The support link is optional, and must be safe to open from an email. */
function readMailSupportUrl(value: string | undefined): string | null {
  if (value === undefined) return null;
  try {
    const url = new URL(value);
    if (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    /* The same safe message covers all invalid values. */
  }
  throw new ConfigError([
    'TIDYNOTEBOOK_MAIL_SUPPORT_URL: name a full http or https address with no user.',
  ]);
}
