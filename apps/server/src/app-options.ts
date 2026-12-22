/** What a deployment or a test supplies to the server besides configuration. */
import type { UsageMeter } from '@tidynotebook/core';
import type {
  ListenerSchedule,
  ObjectStoreSettings,
} from '@tidynotebook/storage-server';
import type { Analytics } from './analytics/recorder.ts';
import type { AuthOptions } from './auth/better-auth.ts';
import type { ApplicationMail, MailTransport } from './auth/mail.ts';
import type { TurnstileVerify } from './auth/turnstile.ts';
import type { LegalTexts } from './config.ts';
import type { ServiceLifecycle } from './lifecycle.ts';
import type { McpTool } from './mcp/registry.ts';
import type { Metrics } from './metrics.ts';
import type { NoticeBounds } from './notices/bounds.ts';
import type { AttemptCounter } from './plugins/attempt-store.ts';
import type {
  HandlerMap,
  IdentityResolver,
  ProtocolAdapter,
} from './plugins/register.ts';
import type { ReadinessProbe } from './routes/health.ts';

/** Everything that a deployment or a test supplies besides configuration. */
export type AppOptions = {
  /** Internal test composition. The production registry has no injected rows. */
  readonly mcpTools?: readonly McpTool[];
  /**
   * The product analytics recorder. Each successful operation of a signed
   * in actor reports its events to it. Absent means analytics is off.
   */
  readonly analytics?: Analytics;
  /** One handler per contract operation id. */
  readonly handlers: HandlerMap;
  /** Injected safe CIMD transport for tests. */
  readonly oauthFetch?: AuthOptions['oauthFetch'];
  /** Injected siteverify transport for tests. */
  readonly turnstileVerify?: TurnstileVerify;
  /** Resolves the actor of an operation that declares a security scheme. */
  readonly identity?: IdentityResolver;
  /** Destination of the structured log, for tests that read log records. */
  readonly logStream?: { write: (line: string) => void };
  /** Maintained protocol libraries that serve part of the HTTP surface. */
  readonly protocols?: readonly ProtocolAdapter[];
  /** Optional custom readiness probes. */
  readonly probes?: readonly ReadinessProbe[];
  /**
   * The lifecycle state of the process, which the readiness answer reads.
   *
   * `createApp` passes it to the handlers that it builds. A caller that
   * supplies its own handler map wires the state into that map instead.
   */
  readonly lifecycle?: ServiceLifecycle;
  /** Custom web assets directory or null to disable web asset serving. */
  readonly webDist?: string | null;
  /**
   * Where the attempt counts of the limited routes live. A deployment passes
   * the counter of the installation, which every process shares (record
   * 0121). A server with no database counts in its own memory.
   */
  readonly attempts?: AttemptCounter;
  /**
   * The mail transport of the environment. The configuration decides it, and
   * a test supplies its own so that it reads every message without a mail
   * server. A transport given here stands for `TIDYNOTEBOOK_SMTP_URL`, so the
   * mail settings of the application are locked (record 0148).
   */
  readonly mail?: MailTransport | null;
  /**
   * Builds the transport of the mail settings that an administrator stores.
   * A test supplies its own, so it reads what those settings send.
   */
  readonly connectMail?: (mail: ApplicationMail) => MailTransport;
  /**
   * The Markdown text of each legal document that this server serves. `main.ts`
   * reads it before the start, so a refusal names its file. A caller that
   * passes nothing gets the files of the configuration read here (record
   * 0140).
   */
  readonly legalTexts?: LegalTexts;
  /**
   * The object store of the installation, with the key pair of an S3 store
   * (record 0192). `main.ts` reads it before the start, so a refusal names
   * its file. A caller that passes nothing gets the store of the
   * configuration.
   */
  readonly objectStore?: ObjectStoreSettings;
  /**
   * The bounds of the notice gateway. A test passes shorter times, and a
   * deployment takes `defaultNoticeBounds` (record 0129).
   */
  readonly noticeBounds?: Partial<NoticeBounds>;
  /**
   * When the sync listener reconnects after a loss. A deployment takes the
   * timers of the runtime. A test holds the reconnect, so the gap of the
   * listener lasts until the test ends it.
   */
  readonly listenerSchedule?: ListenerSchedule;
  /**
   * The meter of the limits of each month (record 0193). `createApp` builds
   * the meter of the installation. A caller of `createAppWithHandlers` that
   * passes none counts nothing and refuses nothing.
   */
  readonly usage?: UsageMeter;
  /** The metrics that the operator listener answers. Absent without one. */
  readonly metrics?: Metrics;
  /**
   * How often this process writes its counts of the month, in milliseconds.
   * A deployment takes `usageWriteIntervalMs`, and a test a shorter time.
   */
  readonly usageWriteIntervalMs?: number;
  /**
   * Where the setup code goes at the start, while no account exists. A
   * deployment takes the standard output, and a test reads the line.
   */
  readonly setupCodeOutput?: (line: string) => void;
};
