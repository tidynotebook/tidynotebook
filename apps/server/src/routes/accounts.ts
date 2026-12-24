/**
 * Handlers of the account and settings operations.
 *
 * The boundary has already validated the request against the contract and the
 * identity hook has already verified the actor, so a handler maps validated
 * input to a use case and maps the domain result back to a declared response.
 * No handler repeats a contract shape and no handler reads the database.
 */
import { requestValidator } from '@tidynotebook/api-contract';
import type { FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import type {
  AccountSettings,
  PreferencesChange,
  ImportedPalette,
  LegalDocuments,
  StoredInstallationSettings,
  Result,
  UsageMeter,
  HostedPlanStore,
  WorkspaceAdminStore,
} from '@tidynotebook/core';
import {
  acceptLegalDocuments,
  createApiKey,
  defaultApiKeyDays,
  listApiKeys,
  listAppChanges,
  listConnectedApps,
  revokeConnectedApp,
  revokeApiKey,
  updateProfile,
  consentRequired,
  openAccountPortal,
  deleteTheme,
  importTheme,
  listSessions,
  readAccountOverview,
  revokeOtherSessions,
  revokeSession,
  updatePreferences,
} from '@tidynotebook/core';
import { requireActor, requireSessionActor } from '../auth/actor.ts';
import { newApiKeySecret } from '../auth/api-key-secrets.ts';
import {
  newPublishedSecret,
  secretDigest,
} from '../auth/publication-secrets.ts';
import { accountMonthBody, controlsBody } from './account-controls.ts';
import { administratorPlan, hostedAccountBody } from './hosted-plan-label.ts';
import { readProperty } from '../values.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import {
  ForbiddenError,
  NotFoundError,
  unwrapDomain,
} from '../plugins/problem.ts';

/** Media type of every answer in this module. */
const jsonMediaType = 'application/json';

/**
 * Turns a domain result into a value or the matching problem.
 *
 * `not_found` is the only code that names a missing record. Every other
 * expected failure of these use cases is a denied permission or a denied rule,
 * and both answer 403 so the answer never says which rule applied.
 */
export function unwrap<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  if (result.error.code === 'not_found') throw new NotFoundError();
  throw new ForbiddenError();
}

/** Reads a validated string member of a request body. */
export function readString(body: unknown, key: string): string {
  const value = readProperty(body, key);
  if (typeof value !== 'string')
    throw new ForbiddenError(`The request body has no ${key}.`);
  return value;
}

/** Reads a validated boolean member of a request body. */
export function readBoolean(body: unknown, key: string): boolean {
  return readProperty(body, key) === true;
}

/** Reads a validated path parameter. */
export function readParameter(request: FastifyRequest, key: string): string {
  const value = readProperty(request.params, key);
  if (typeof value !== 'string')
    throw new NotFoundError(`The request names no ${key}.`);
  return value;
}

function isPreferencesChange(body: unknown): body is PreferencesChange {
  return requestValidator('updatePreferences', 'body')?.(body) === true;
}

/** The public shape of one palette of an imported theme. */
function paletteBody(palette: ImportedPalette): Record<string, unknown> {
  return { tokens: { ...palette.tokens }, syntax: { ...palette.syntax } };
}

/** The public shape of stored settings, with the imported themes. */
function preferencesBody(
  preferences: AccountSettings,
): Record<string, unknown> {
  return {
    appearance: preferences.appearance,
    themeFamily: preferences.themeFamily,
    spellCheck: preferences.spellCheck,
    usageAnalytics: preferences.usageAnalytics,
    usageAnalyticsPeriod: preferences.usageAnalyticsPeriod,
    startView: preferences.startView,
    display: preferences.display,
    tasks: preferences.tasks,
    themes: preferences.themes.map((theme) => ({
      themeId: theme.themeId,
      name: theme.name,
      ...(theme.light === null ? {} : { light: paletteBody(theme.light) }),
      ...(theme.dark === null ? {} : { dark: paletteBody(theme.dark) }),
    })),
  };
}

/** Reads one colour group of a validated palette of a request body. */
function colourGroup(value: unknown): Readonly<Record<string, string>> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new ForbiddenError('The request body has an invalid palette.');
  const colours: Record<string, string> = {};
  for (const [name, colour] of Object.entries(value)) {
    if (typeof colour !== 'string')
      throw new ForbiddenError('The request body has an invalid colour.');
    colours[name] = colour;
  }
  return colours;
}

/** Reads one validated palette that the body may leave out. */
function paletteOf(body: unknown, key: string): ImportedPalette | null {
  const value = readProperty(body, key);
  if (value === undefined) return null;
  return {
    tokens: colourGroup(readProperty(value, 'tokens')),
    syntax: colourGroup(readProperty(value, 'syntax')),
  };
}

/** Builds the account and settings handlers. */
export function createAccountHandlers(
  store: WorkspaceAdminStore,
  /**
   * The legal documents that apply now. An accept gives the settings that its
   * own transaction read.
   */
  legalDocuments: (
    stored?: StoredInstallationSettings,
  ) => Promise<LegalDocuments | null>,
  /** The account portal of the operator and the help page, or `null`. */
  {
    accountPortal,
    supportUrl,
  }: Readonly<Record<'accountPortal' | 'supportUrl', string | null>>,
  /** The counts and the closures of the month. */
  usage: Pick<UsageMeter, 'accountMonth'>,
  mcpAuthorization = false,
  hostedPlans?: HostedPlanStore,
): HandlerMap {
  return {
    listConnectedApps: async (request): Promise<HandlerResult> => {
      if (!mcpAuthorization) throw new NotFoundError();
      const apps = unwrapDomain(
        await listConnectedApps(store, requireActor(request).actor),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        headers: [['cache-control', 'no-store']],
        body: { apps },
      };
    },
    listConnectedAppChanges: async (request): Promise<HandlerResult> => {
      if (!mcpAuthorization) throw new NotFoundError();
      const cursor = readProperty(request.query, 'cursor');
      const limit = readProperty(request.query, 'limit');
      return {
        status: 200,
        mediaType: jsonMediaType,
        headers: [['cache-control', 'no-store']],
        body: unwrapDomain(
          await listAppChanges(
            store,
            requireActor(request).actor,
            readParameter(request, 'grantId'),
            {
              cursor: typeof cursor === 'string' ? cursor : null,
              limit: typeof limit === 'number' ? limit : null,
            },
          ),
        ),
      };
    },
    revokeConnectedApp: async (request): Promise<HandlerResult> => {
      if (!mcpAuthorization) throw new NotFoundError();
      unwrapDomain(
        await revokeConnectedApp(
          store,
          requireActor(request).actor,
          readParameter(request, 'grantId'),
        ),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        headers: [['cache-control', 'no-store']],
        body: { removed: true },
      };
    },
    listApiKeys: async (request): Promise<HandlerResult> => ({
      status: 200,
      mediaType: jsonMediaType,
      headers: [['cache-control', 'no-store']],
      body: {
        keys: unwrapDomain(
          await listApiKeys(store, requireActor(request).actor),
        ),
      },
    }),
    createApiKey: async (request): Promise<HandlerResult> => {
      const token = newApiKeySecret();
      const days = readProperty(request.body, 'expiresInDays');
      const key = unwrapDomain(
        await createApiKey(store, requireActor(request).actor, {
          keyId: randomUUID(),
          name: readString(request.body, 'name'),
          tokenDigest: secretDigest.digest(token),
          expiresInDays: typeof days === 'number' ? days : defaultApiKeyDays,
        }),
      );
      return {
        status: 201,
        mediaType: jsonMediaType,
        headers: [['cache-control', 'no-store']],
        body: { key, token },
      };
    },
    revokeApiKey: async (request): Promise<HandlerResult> => {
      unwrapDomain(
        await revokeApiKey(
          store,
          requireActor(request).actor,
          readParameter(request, 'keyId'),
        ),
      );
      return { status: 200, mediaType: jsonMediaType, body: { removed: true } };
    },
    updateProfile: async (request): Promise<HandlerResult> => {
      unwrapDomain(
        await updateProfile(
          store,
          requireActor(request).actor,
          readString(request.body, 'name'),
        ),
      );
      return { status: 200, mediaType: jsonMediaType, body: { status: true } };
    },
    openAccountPortal: async (request): Promise<HandlerResult> => {
      const { actor } = requireSessionActor(request);
      // The token travels once, in the address, and only its digest is at
      // rest, as the secret of a published link.
      const token = newPublishedSecret();
      const url = unwrap(
        await openAccountPortal(store, actor, {
          portal: accountPortal,
          path: readString(request.body, 'path'),
          token,
          tokenDigest: secretDigest.digest(token),
        }),
      );
      return { status: 200, mediaType: jsonMediaType, body: { url } };
    },

    getHostedPlan: async (request): Promise<HandlerResult> => {
      const { actor } = requireSessionActor(request);
      if (hostedPlans === undefined) throw new NotFoundError();
      const details = await hostedPlans.hostedPlanUsage(actor);
      if (details === null) throw new NotFoundError();
      return {
        status: 200,
        mediaType: jsonMediaType,
        headers: [['cache-control', 'no-store']],
        body: {
          plan:
            details.role === 'administrator' ? administratorPlan : details.plan,
          storage: {
            usedBytes: Number(details.usedBytes),
            limitBytes: Number(details.controls.limitBytes),
          },
          textBytes: Number(details.textBytes),
          ownedWorkspaces: details.ownedWorkspaces,
          controls: controlsBody(details.controls),
          month: accountMonthBody(await usage.accountMonth(actor.accountId)),
          seats: details.seats,
        },
      };
    },

    getAccount: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const { settings, standing, consent } = unwrap(
        await readAccountOverview(store, resolved.actor),
      );
      const month = await usage.accountMonth(resolved.actor.accountId);
      const showPlan = hostedPlans !== undefined && resolved.sessionId !== null;
      const { role, controls } = standing;
      const hosted = showPlan
        ? hostedAccountBody(
            controls,
            role === 'administrator'
              ? administratorPlan
              : await hostedPlans.hostedPlan(resolved.actor, controls.revision),
            supportUrl,
          )
        : {};
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: {
          accountId: resolved.actor.accountId,
          email: resolved.email,
          name: resolved.name,
          installationRole: standing.role,
          storage: {
            usedBytes: Number(standing.usedBytes),
            limitBytes: Number(standing.limitBytes),
          },
          preferences: preferencesBody(settings),
          // The application opens only after consent to the current legal
          // documents.
          consentRequired: consentRequired(await legalDocuments(), consent),
          // A locked account opens one screen, and the portal is its one
          // action when the installation names one.
          controls: controlsBody(standing.controls),
          // What the account sent this month, and each closure that holds
          // it until the next month.
          month: accountMonthBody(month),
          accountPortal: accountPortal !== null,
          ...hosted,
          mcpAuthorization,
        },
      };
    },

    acceptLegalDocuments: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      // A refusal names its own code, so the page can say that a version
      // changed while the person read it.
      unwrapDomain(
        await acceptLegalDocuments(store, resolved.actor, legalDocuments, {
          termsVersion: readString(request.body, 'termsVersion'),
          privacyVersion: readString(request.body, 'privacyVersion'),
        }),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: { accepted: true },
      };
    },

    listSessions: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const sessions = unwrap(
        await listSessions(store, resolved.actor, resolved.sessionId),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: {
          // Each member is named, so no member of the store, and never a
          // token, reaches the answer.
          sessions: sessions.map((session) => ({
            sessionId: session.sessionId,
            current: session.current,
            userAgent: session.userAgent,
            createdAt: session.createdAt,
            lastActiveAt: session.lastActiveAt,
            expiresAt: session.expiresAt,
          })),
        },
      };
    },

    revokeSession: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      unwrap(
        await revokeSession(
          store,
          resolved.actor,
          readParameter(request, 'sessionId'),
        ),
      );
      return { status: 200, mediaType: jsonMediaType, body: { removed: true } };
    },

    revokeOtherSessions: async (request): Promise<HandlerResult> => {
      const resolved = requireSessionActor(request);
      const revoked = unwrap(
        await revokeOtherSessions(store, resolved.actor, resolved.sessionId),
      );
      return { status: 200, mediaType: jsonMediaType, body: { revoked } };
    },

    updatePreferences: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const body = request.body;
      if (!isPreferencesChange(body))
        throw new ForbiddenError('The account settings are invalid.');
      const stored = unwrap(
        await updatePreferences(store, resolved.actor, body),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: preferencesBody(stored),
      };
    },

    importTheme: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const stored = unwrapDomain(
        await importTheme(
          store,
          resolved.actor,
          {
            name: readString(request.body, 'name'),
            light: paletteOf(request.body, 'light'),
            dark: paletteOf(request.body, 'dark'),
          },
          randomUUID(),
        ),
      );
      return {
        status: 201,
        mediaType: jsonMediaType,
        body: preferencesBody(stored),
      };
    },

    deleteTheme: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const stored = unwrapDomain(
        await deleteTheme(
          store,
          resolved.actor,
          readParameter(request, 'themeId'),
        ),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: preferencesBody(stored),
      };
    },
  };
}
