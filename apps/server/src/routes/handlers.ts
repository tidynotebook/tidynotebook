import type { PublicFooterOptions } from '@tidynotebook/ui/public-footer';
/**
 * Handlers of the operations that the contract declares today.
 *
 * A handler returns a status, a media type, and a body. The boundary validates
 * that body against the declared response schema before it is sent, so a
 * handler never has to repeat the contract shape. The body of each handler
 * lives in the file of its area, and this file only assembles the map.
 */
import { analyticsOffRecorder, type Analytics } from '../analytics/recorder.ts';
import { createIngestHandlers } from './ingest.ts';
import {
  createBrowserErrorSink,
  type BrowserErrorSink,
} from '../telemetry/browser-errors.ts';
import type { DebugIds } from '../telemetry/debug-ids.ts';
import {
  AttemptCounters,
  type AttemptCounter,
} from '../plugins/attempt-store.ts';
import type {
  HostedPlanStore,
  InstallationStore,
  OperatorStore,
  PasswordHasher,
  ReaderRefusalCause,
  UsageMeter,
  WorkspaceAdminStore,
  TagFill,
  WorkspaceStore,
} from '@tidynotebook/core';
import { emptyInstallationSettings } from '@tidynotebook/core';
import type { InstallationSettings } from '../installation-settings.ts';
import { createAdministrationHandlers } from './administration.ts';
import type { ServerConfig } from '../config.ts';
import type { ServiceLifecycle } from '../lifecycle.ts';
import { runningLifecycle } from '../lifecycle.ts';
import { createAccountHandlers } from './accounts.ts';
import { createAppendHandlers } from './append.ts';
import { createOperatorHandlers } from './operator.ts';
import { createExportHandlers } from './export.ts';
import { createFileHandlers, missingWorkspaceStore } from './files.ts';
import { createWorkspaceHandlers } from './workspaces.ts';
import type { ReadinessProbe } from './health.ts';
import { configurationProbe, createServiceHandlers } from './health.ts';
import type { HandlerMap } from '../plugins/register.ts';
import type { PublishedPageAssets } from '../plugins/security-headers.ts';
import type { renderMarkdown } from '@tidynotebook/markdown';

import {
  type AttachmentStore,
  type NotePreparation,
  type WorkspaceStoreHandle,
} from '@tidynotebook/storage-server';
import { createAttachmentHandlers } from './attachments.ts';
import { createHistoryHandlers } from './history.ts';
import { createLostImageHandlers } from './lost-images.ts';
import {
  createNotificationChannelHandlers,
  type ChannelProviders,
} from './notification-channels.ts';
import {
  createNotificationReceiptHandler,
  createNotificationReceipts,
} from '../notifications/receipts.ts';
import { createTaskHandlers } from './tasks.ts';
import { createChangeSummaryHandlers } from './change-summaries.ts';
import { createSyncHandlers } from './sync.ts';
import { createSearchHandlers } from './search.ts';
import { createImportHandlers } from './import.ts';
import { scratchFolder } from './scratch.ts';
import type { ArchiveJobs } from './archive-jobs.ts';
import { createBacklinkHandlers } from './backlinks.ts';
import { createDailyNoteHandlers } from './daily-notes.ts';
import { createFavoriteHandlers } from './favorites.ts';
import { createReadOnlyFolderHandlers } from './read-only-folders.ts';
import { createTagHandlers } from './tags.ts';
import { createTemplateHandlers } from './templates.ts';
import { secretDigest } from '../auth/publication-secrets.ts';
import { createPublicationHandlers } from './publications.ts';
import { createPublishedHandlers } from './published.ts';
import { createLegalHandlers, type LegalDependencies } from './legal.ts';
import {
  createAddressSeal,
  createMailPasswordSeal,
  createNotificationChannelSeal,
} from '../auth/seal.ts';
import { createInstallationSettings } from '../installation-settings.ts';
import { publishedOrigin } from '../served-origins.ts';
import { chargeReader } from '../usage/boundary.ts';
import { unmeteredUsage } from '../usage/writes.ts';

/**
 * A store that is not there yet.
 *
 * Every deployment supplies the real store. A test that only checks the
 * service operations may leave it out, and then an account operation answers
 * with a generic server error instead of pretending to work.
 */
function missingStore(): WorkspaceAdminStore & InstallationStore {
  const fail = (): never => {
    throw new Error(
      'Tidy Notebook: the server was built without an account store.',
    );
  };
  return { account: fail, workspace: fail, installation: fail };
}

function missingOperatorStore(): OperatorStore {
  const unavailable = (): Promise<never> =>
    Promise.reject(
      new Error(
        'Tidy Notebook: the server was built without an operator store.',
      ),
    );
  return {
    operator: unavailable,
    operatorSeatUsage: unavailable,
  };
}

function imageHandlers(
  content: WorkspaceStore,
  attachments: AttachmentStore,
  { limits, storageRoot }: ServerConfig,
): HandlerMap {
  const scratch = scratchFolder(storageRoot);
  return {
    ...createAttachmentHandlers(content, attachments, limits, scratch),
    ...createLostImageHandlers(attachments, limits, scratch),
  };
}

function missingAttachmentStore(): AttachmentStore {
  const fail = (): never => {
    throw new Error(
      'Tidy Notebook: the server was built without an attachment store.',
    );
  };
  return {
    saveTemporaryAttachment: fail,
    getAttachmentObject: fail,
    knownDigests: fail,
    finalizeAttachmentObject: fail,
    readAttachmentRevision: fail,
    readPublishedAttachmentRevision: fail,
    archivePlan: fail,
    permitArchiveRead: fail,
    taskArchive: fail,
    readArchiveNotes: fail,
    workspaceRoom: fail,
    reclaimAttachments: fail,
    stageAttachmentBytes: fail,
    get objects(): never {
      return fail();
    },
  };
}

function missingArchiveJobs(): ArchiveJobs {
  const unavailable = () =>
    Promise.reject(
      new Error('Tidy Notebook: the server was built without archive jobs.'),
    );
  return {
    dueArchiveDeletes: unavailable,
    withArchiveDeleteClaim: unavailable,
    readArchiveDeleteSession: unavailable,
    finishArchiveDelete: unavailable,
    retryArchiveDelete: unavailable,
    claimArchiveRetirementDelete: unavailable,
    preserveArchiveIntake: unavailable,
    runObjectCleanup: unavailable,
    queueOrphanedArchiveIntake: unavailable,
    reserve: unavailable,
    serializeImportStart: unavailable,
  };
}

/**
 * The store of a published link, both of its sides and its one write.
 *
 * The reader side is a read-only port, the owner side needs a verified actor,
 * and the unlock is the one write of the boundary. One value carries the three,
 * so a composition cannot supply one without the others.
 */
export type PublicationStores = Pick<
  WorkspaceStoreHandle,
  'publications' | 'publishedLinks' | 'unlockPublication' | 'reportPublication'
>;

/** What the published link operations need from the composition. */
export type PublicationDependencies = {
  readonly store: PublicationStores;
  /** The bytes of an attachment revision that a published note names. */
  readonly attachments: AttachmentStore;
  /** The password rule of the account path, which a link reuses. */
  readonly hasher: PasswordHasher;
  /** The stylesheets of the built application document. */
  readonly stylesheets: () => readonly string[];
  readonly footer?: () => Promise<PublicFooterOptions>;
  /**
   * The script of a published page and the diagram frame document of the
   * build. A composition that leaves it out serves every diagram as its source
   * and every code block with no copy action.
   */
  readonly pageScript?: () => PublishedPageAssets | null;
  /**
   * The link preview of the installation. A composition that
   * leaves it out writes no preview tags.
   */
  readonly linkPreview?: string | null;
  /** The renderer of a published note, for a test that counts its calls. */
  readonly render?: typeof renderMarkdown;
  /** Where the cause of a reader refusal goes, for the operator only. */
  readonly recordRefusal: (cause: ReaderRefusalCause) => void;
};

/** What the handlers need from the composition. */
export type HandlerDependencies = {
  /** The account, workspace and installation store of the deployment. */
  readonly store?: WorkspaceAdminStore & InstallationStore;
  /**
   * The decider of the mail transport and of the legal documents. A test that
   * checks the service operations leaves it out, and the installation then has
   * neither.
   */
  readonly settings?: InstallationSettings;
  /**
   * Whether a password is the current one of an identity user. A test that
   * checks the service operations leaves it out, and every check fails.
   */
  readonly verifyPassword?: (
    authUserId: string,
    password: string,
  ) => Promise<boolean>;
  /** Tells the process that a legal document changed. */
  readonly legalChanged?: () => void;
  /** The workspace content store of the deployment. */
  readonly content?: WorkspaceStore & Partial<NotePreparation & TagFill>;
  /** The attachment store of the deployment. */
  readonly attachments?: AttachmentStore;
  /**
   * The archive jobs of the installation. A test that checks the service
   * operations leaves it out, and an import or an export then answers a server
   * error.
   */
  readonly archiveJobs?: ArchiveJobs;
  /**
   * The lifecycle state of the process, which the readiness answer reads.
   *
   * `main.ts` owns it and the stop moves it. A server that owns no signal
   * handler leaves it out and always reports that it runs.
   */
  readonly lifecycle?: ServiceLifecycle;
  /**
   * The published link surface of the deployment.
   *
   * A test that checks the service operations leaves it out. The page of a
   * link then answers the one document of a link that opens nothing, because
   * no token of such a build opens anything.
   */
  readonly publications?: PublicationDependencies;
  /**
   * The subprotocols of the notice stream that this process opens now. A server
   * without a notice gateway offers none.
   */
  readonly noticeProtocols?: () => readonly string[];
  /**
   * The legal documents that this server serves. A test that checks the service
   * operations leaves it out, and each page answers not found.
   */
  readonly legal?: LegalDependencies;
  /**
   * The store of the operator API. A test that checks the service operations
   * leaves it out, and an operator operation that passes the token then answers
   * a server error.
   */
  readonly operator?: OperatorStore;
  readonly hostedPlans?: HostedPlanStore;
  /**
   * The meter of the limits of each month. A test that checks the service
   * operations leaves it out, and every month then reads zero and closes
   * nothing.
   */
  readonly usage?: UsageMeter;
  readonly channelProviders?: ChannelProviders;
  readonly recordNotificationReceipt?: (id: string) => Promise<void>;
  /**
   * The product analytics recorder. A server with analytics off leaves it
   * out, and the ingest operation answers 404.
   */
  readonly analytics?: Analytics;
  /** The attempt counter that every replica shares, for per-account limits. */
  readonly attempts?: AttemptCounter;
  /**
   * The sink of the browser error reports. Absent means the sink of
   * `config.browserErrors`, which is none when the reports are off.
   */
  readonly browserErrors?: BrowserErrorSink;
  /** The debug IDs of the served browser scripts, for the sink above. */
  readonly webDebugIds?: DebugIds;
};

/**
 * Builds the handler map for the operations in the contract.
 *
 * An operation that a protocol library serves has no entry here. The contract
 * marks such an operation, and `registerOperations` mounts it through that
 * adapter's exact path list instead.
 */
export function createHandlers(
  config: ServerConfig,
  probes: readonly ReadinessProbe[] = [configurationProbe(config)],
  dependencies: HandlerDependencies = {},
): HandlerMap {
  const store = dependencies.store ?? missingStore();
  const content = dependencies.content ?? missingWorkspaceStore();
  const attachments = dependencies.attachments ?? missingAttachmentStore();
  const archiveJobs = dependencies.archiveJobs ?? missingArchiveJobs();
  const settings =
    dependencies.settings ??
    createInstallationSettings({
      config,
      // A server with no settings decider holds no setting at all.
      reader: {
        installationSettings: () => Promise.resolve(emptyInstallationSettings),
      },
      environmentMail: null,
      environmentTexts: { terms: null, privacy: null },
      passwordSeal: createMailPasswordSeal(config.authSecret),
    });
  const lifecycle = dependencies.lifecycle ?? runningLifecycle;
  const published = dependencies.publications;
  const usage = dependencies.usage ?? unmeteredUsage();
  const analytics = dependencies.analytics ?? analyticsOffRecorder;
  const accountHandlers = createAccountHandlers(
    store,
    async (stored) => (await settings.legal(stored)).documents,
    { accountPortal: config.accountPortal, supportUrl: config.mailSupportUrl },
    usage,
    config.mcpOrigin !== null,
    config.hostedPlanDisplay ? dependencies.hostedPlans : undefined,
  );
  // A report keeps the address of its link sealed with a key of this server.
  // The address names the published origin when there is one.
  const seal = createAddressSeal(config.authSecret);
  const readerOrigin = publishedOrigin(config.servedOrigins) ?? config.origin;
  return {
    ...accountHandlers,
    ...createIngestHandlers({
      analytics,
      browserErrors:
        dependencies.browserErrors ??
        (config.browserErrors === null
          ? null
          : createBrowserErrorSink({
              settings: config.browserErrors,
              ...(dependencies.webDebugIds === undefined
                ? {}
                : { debugIds: dependencies.webDebugIds }),
            })),
      attempts: dependencies.attempts ?? new AttemptCounters(),
      windowMs: config.rateLimit.windowSeconds * 1000,
      addressMax: config.rateLimit.ingestMax,
      accountMax: config.rateLimit.ingestMax,
    }),
    ...createOperatorHandlers({
      store: dependencies.operator ?? missingOperatorStore(),
      identity: config.hostedPlanWriterIdentity,
      clock: () => new Date(),
      analytics,
    }),
    ...createFileHandlers(dependencies.content ?? missingWorkspaceStore()),
    ...createHistoryHandlers(dependencies.content ?? missingWorkspaceStore()),
    ...createNotificationChannelHandlers(
      store,
      createNotificationChannelSeal(config.authSecret),
      dependencies.channelProviders ?? {
        supports: () => false,
        pushKey: null,
        test: () => Promise.resolve('unavailable'),
      },
    ),
    recordNotificationReceipt: createNotificationReceiptHandler(
      createNotificationReceipts(config.authSecret),
      dependencies.recordNotificationReceipt ??
        (() =>
          Promise.reject(
            new Error(
              'Tidy Notebook: the server was built without a notification receipt store.',
            ),
          )),
    ),
    ...createTaskHandlers(dependencies.content ?? missingWorkspaceStore()),
    ...createChangeSummaryHandlers(content),
    ...createSyncHandlers(content, dependencies.noticeProtocols ?? (() => [])),
    ...createSearchHandlers(content),
    ...createBacklinkHandlers(content),
    ...createTagHandlers(content),
    ...createDailyNoteHandlers(content),
    ...createAppendHandlers(content, store),
    ...createTemplateHandlers(content),
    ...createFavoriteHandlers(content),
    ...createReadOnlyFolderHandlers(content),
    ...imageHandlers(content, attachments, config),
    ...createExportHandlers(content, attachments, archiveJobs),
    ...createImportHandlers(
      content,
      attachments,
      archiveJobs,
      config.limits,
      scratchFolder(config.storageRoot),
      () => config.archiveIntakeV2,
    ),
    ...createWorkspaceHandlers(
      store,
      dependencies.attachments,
      dependencies.archiveJobs,
      config.limits.requestTimeoutMs,
    ),
    ...createAdministrationHandlers({
      store,
      settings,
      passwordSeal: createMailPasswordSeal(config.authSecret),
      origin: config.origin,
      invitationLifetimeHours: config.accounts.invitationLifetimeHours,
      defaultLimitBytes: config.accounts.limitBytes,
      openAddress: (sealed) => seal.open(sealed),
      verifyPassword:
        dependencies.verifyPassword ?? (() => Promise.resolve(false)),
      analytics,
      ...(dependencies.legalChanged === undefined
        ? {}
        : { legalChanged: dependencies.legalChanged }),
    }),
    ...createPublicationHandlers(
      published === undefined
        ? undefined
        : {
            links: published.store.publishedLinks,
            hasher: published.hasher,
            secrets: secretDigest,
            clock: Date.now,
          },
    ),
    ...createPublishedHandlers(
      published === undefined
        ? undefined
        : {
            store: published.store.publications,
            unlock: (attempt) => published.store.unlockPublication(attempt),
            report: (report) => published.store.reportPublication(report),
            sealLink: (token) =>
              seal.seal(
                `${readerOrigin}/published/${encodeURIComponent(token)}`,
              ),
            attachments: published.attachments,
            secrets: secretDigest,
            hasher: published.hasher,
            stylesheets: published.stylesheets,
            ...(published.footer === undefined
              ? {}
              : { footer: published.footer }),
            pageScript: published.pageScript ?? (() => null),
            linkPreview: published.linkPreview ?? null,
            ...(published.render === undefined
              ? {}
              : { render: published.render }),
            clock: Date.now,
            recordRefusal: published.recordRefusal,
            usage: {
              state: (workspaceId) => usage.publishedState(workspaceId),
              charge: chargeReader,
            },
          },
    ),
    ...createLegalHandlers(dependencies.legal),
    ...createServiceHandlers(probes, lifecycle),
  };
}
