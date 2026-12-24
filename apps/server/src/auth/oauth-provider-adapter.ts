import type { BetterAuthPlugin } from 'better-auth';
import type { oauthProvider } from '@better-auth/oauth-provider';
import { parseJson } from './protocol/json.ts';

// NUL is outside the OAuth prompt token grammar. The provider must reject
// this value through its own client and redirect validation.
const refusedOAuthCreatePrompt = 'tidy\u0000unsupported-create';

/**
 * Match the provider's parsePrompt rule. Split on spaces and trim each
 * token before the comparison. Review this rule when the provider changes.
 */
export function oauthCreateRequested(prompt: unknown): boolean {
  return (
    typeof prompt === 'string' &&
    prompt.split(' ').some((token) => token.trim() === 'create')
  );
}

/** Canonical tokens let the provider remove each completed step once. */
export function oauthNormalizedPrompt(prompt: string): string | undefined {
  const tokens = prompt
    .split(' ')
    .map((token) => token.trim())
    .filter(Boolean);
  const normalized = [...new Set(tokens)].join(' ');
  return normalized === '' ? undefined : normalized;
}

/**
 * oauth2Authorize has an items?: undefined schema union that cannot satisfy
 * exactOptionalPropertyTypes. The contract owns this documentation. Remove
 * the metadata adjustment when the upstream endpoint type can be used directly.
 * The adapter also refuses account creation before an OAuth page opens.
 *
 * The provider revokes the tokens that a session issued when that session
 * ends. Here, the end of a session does not end the connection of an app, so
 * the adapter removes these hooks. The database deletes the tokens when the
 * person disconnects the app or sets a new password, and when an administrator
 * disables or deletes the account.
 */
export function adaptOAuthProvider(
  provider: ReturnType<typeof oauthProvider>,
): BetterAuthPlugin {
  const original = provider.endpoints.oauth2Authorize;
  const { parameters: _parameters, ...openapi } =
    original.options.metadata.openapi;
  const options = {
    ...original.options,
    metadata: { ...original.options.metadata, openapi },
  };
  const authorize = Object.assign(
    async (...args: Parameters<typeof original>) => {
      const [input] = args;
      const prompt: unknown = input?.query?.prompt;
      if (input === undefined || typeof prompt !== 'string')
        return original(...args);
      const query: Record<string, unknown> = { ...input.query };
      const normalized = oauthNormalizedPrompt(prompt);
      if (normalized === undefined) delete query.prompt;
      else query.prompt = normalized;
      const normalizedInput = { ...input, body: input.body ?? {}, query };
      if (!oauthCreateRequested(normalized)) return original(normalizedInput);
      const response = await original({
        ...normalizedInput,
        query: { ...query, prompt: refusedOAuthCreatePrompt },
        asResponse: true,
      });
      const neutralAddress = (raw: string): string => {
        const url = new URL(raw);
        for (const fields of [
          url.searchParams,
          new URLSearchParams(url.hash.slice(1)),
        ]) {
          if (
            fields.get('error_description')?.includes(refusedOAuthCreatePrompt)
          )
            fields.set(
              'error_description',
              'Account creation is not supported.',
            );
          if (fields !== url.searchParams && url.hash !== '')
            url.hash = fields.toString();
        }
        return url.href;
      };
      const location = response.headers.get('location');
      if (location !== null) {
        const headers = new Headers(response.headers);
        headers.set('location', neutralAddress(location));
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      }
      const result = parseJson(await response.clone().text());
      if (
        result.ok &&
        result.value !== null &&
        typeof result.value === 'object'
      ) {
        const body = Object.fromEntries(Object.entries(result.value));
        if (body.redirect === true && typeof body.url === 'string')
          return new Response(
            JSON.stringify({ ...body, url: neutralAddress(body.url) }),
            { status: response.status, headers: response.headers },
          );
      }
      return response;
    },
    { ...original, path: original.path, options },
  );
  return {
    ...provider,
    init: async (context) => {
      const { options: initialized } = await provider.init(context);
      const { delete: _revocation, ...session } =
        initialized.databaseHooks.session;
      return {
        options: {
          ...initialized,
          databaseHooks: { ...initialized.databaseHooks, session },
        },
      };
    },
    endpoints: { ...provider.endpoints, oauth2Authorize: authorize },
  };
}
