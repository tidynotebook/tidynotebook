/** The MCP authorization policy. */
export const oauthAreas = ['notes', 'tasks'] as const;
export const oauthAreaScopes = [
  'notes:read',
  'notes:write',
  'tasks:read',
  'tasks:write',
] as const;
export type OAuthAreaScope = (typeof oauthAreaScopes)[number];
export const oauthScopes = [...oauthAreaScopes, 'offline_access'] as const;
export function isOAuthAreaScope(scope: string): scope is OAuthAreaScope {
  return oauthAreaScopes.some((value) => value === scope);
}
export const oauthGrantTypes = ['authorization_code', 'refresh_token'] as const;
export const oauthAccessLifetimeSeconds = 60 * 60;
/** Each refresh starts this time again, so only a connection that nobody uses ends. */
export const oauthRefreshLifetimeSeconds = 365 * 24 * 60 * 60;
/**
 * The time in which a used refresh token gets the same answer again. Two
 * processes of one agent, or a client that lost the answer, then keep the
 * connection.
 */
export const oauthRefreshRepeatSeconds = 5 * 60;
/** The clients that anyone can register and that no person has connected. */
export const maxUnconnectedOAuthClients = 1000;
export const maxOAuthGrants = 25;

/** Repeat consent keeps its slot. Only a new pair needs room. */
export function oauthGrantCountAllowed(
  count: number,
  existing: boolean,
): boolean {
  return (
    Number.isInteger(count) &&
    count >= 0 &&
    (existing || count < maxOAuthGrants)
  );
}

/** A write scope needs the read scope of the same area. */
export function oauthScopeAllowed(value: string): boolean {
  const scopes = value.split(' ');
  return (
    oauthAreas.some((area) => scopes.includes(area + ':read')) &&
    oauthAreas.every(
      (area) =>
        !scopes.includes(area + ':write') || scopes.includes(area + ':read'),
    ) &&
    scopes.every((scope) => oauthScopes.some((known) => known === scope))
  );
}

/** The person can give a subset of the requested access. */
export function oauthConsentScopeAllowed(
  requested: string,
  accepted: string,
): boolean {
  return (
    oauthScopeAllowed(accepted) &&
    accepted.split(' ').every((scope) => requested.split(' ').includes(scope))
  );
}

/** A client name and its claimed links cannot establish its identity. */
export type OAuthClientIdentity =
  | { readonly kind: 'cimd'; readonly host: string }
  | { readonly kind: 'unverified' }
  | { readonly kind: 'invalid' };

/** Only the host of a CIMD document is an identity for display. */
export function oauthClientIdentity(raw: string): OAuthClientIdentity {
  if (!raw.startsWith('https://')) return { kind: 'unverified' };
  const address = oauthAddress(raw);
  if (address === null || address.protocol !== 'https:' || address.hash !== '')
    return { kind: 'invalid' };
  return { kind: 'cimd', host: address.host };
}

export type OAuthRedirectAddress =
  | { readonly kind: 'web'; readonly host: string; readonly loopback: boolean }
  | { readonly kind: 'native' }
  | { readonly kind: 'invalid' };

/** Parse an external address without I/O. Refuse credentials and ambiguous bytes. */
function oauthAddress(raw: string): URL | null {
  if (
    Array.from(raw).some(
      (character) =>
        character.charCodeAt(0) <= 0x20 ||
        character.charCodeAt(0) === 0x7f ||
        character === '\\',
    )
  )
    return null;
  try {
    const address = new URL(raw);
    return address.username === '' && address.password === '' ? address : null;
  } catch {
    return null;
  }
}

/** The redirect host, or the warning category for an app on this computer. */
export function oauthRedirectAddress(raw: string): OAuthRedirectAddress {
  const address = oauthAddress(raw);
  if (address === null) return { kind: 'invalid' };
  if (address.protocol !== 'https:' && address.protocol !== 'http:') {
    if (['javascript:', 'data:', 'file:', 'blob:'].includes(address.protocol))
      return { kind: 'invalid' };
    return { kind: 'native' };
  }
  if (address.hostname === '') return { kind: 'invalid' };
  return {
    kind: 'web',
    host: address.host,
    loopback:
      address.hostname === 'localhost' ||
      address.hostname === '[::1]' ||
      /^127\./.test(address.hostname),
  };
}

/** The assistant providers that product analytics names. */
export type AssistantProvider = 'claude' | 'chatgpt' | 'other';

const assistantHosts: readonly (readonly [AssistantProvider, string])[] = [
  ['claude', 'claude.ai'],
  ['claude', 'claude.com'],
  ['claude', 'anthropic.com'],
  ['chatgpt', 'chatgpt.com'],
  ['chatgpt', 'openai.com'],
];

function providerOfHost(host: string): AssistantProvider {
  const name = host.toLowerCase().replace(/:\d+$/, '');
  for (const [provider, domain] of assistantHosts)
    if (name === domain || name.endsWith('.' + domain)) return provider;
  return 'other';
}

/**
 * The provider of an assistant app, for product analytics only. A CIMD host
 * decides. Otherwise every web redirect address must name the same provider,
 * because only that provider can take the code. The client name is a claim,
 * so it decides nothing.
 */
export function assistantProviderOf(
  clientId: string,
  redirectUris: readonly string[],
): AssistantProvider {
  const identity = oauthClientIdentity(clientId);
  if (identity.kind === 'cimd') return providerOfHost(identity.host);
  const providers = new Set<AssistantProvider>();
  for (const raw of redirectUris) {
    const address = oauthRedirectAddress(raw);
    providers.add(
      address.kind === 'web' && !address.loopback
        ? providerOfHost(address.host)
        : 'other',
    );
  }
  const [only] = providers;
  return providers.size === 1 && only !== undefined ? only : 'other';
}
