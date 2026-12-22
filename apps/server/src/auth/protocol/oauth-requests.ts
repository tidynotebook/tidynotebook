import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  oauthConsentScopeAllowed,
  oauthGrantTypes,
  oauthScopeAllowed,
} from '@tidynotebook/core';
import type { ServerConfig } from '../../config.ts';
import type { ProtocolResult } from '../../plugins/register.ts';
import { parseJson } from './json.ts';
import { oauthFailure } from './oauth-answers.ts';

/** Parses one supported protocol request without changing its bytes. */
export function oauthRequestFields(request: FastifyRequest): URLSearchParams {
  const path = request.url.split('?')[0] ?? '';
  if (request.method === 'GET')
    return new URL(request.url, 'http://request.invalid').searchParams;
  if (!Buffer.isBuffer(request.body)) return new URLSearchParams();
  if (path.endsWith('/token') || path.endsWith('/revoke'))
    return new URLSearchParams(request.body.toString('utf8'));
  const parsed = parseJson(request.body.toString('utf8'));
  if (!parsed.ok || parsed.value === null || typeof parsed.value !== 'object')
    return new URLSearchParams();
  const fields = new URLSearchParams();
  for (const [key, value] of Object.entries(parsed.value))
    if (
      typeof value === 'string' ||
      (key === 'accept' && typeof value === 'boolean')
    )
      fields.set(key, String(value));
  return fields;
}

/** Selects the same grant credential as the provider, before its digest lookup. */
export function oauthRequestCredential(
  path: string,
  fields: URLSearchParams,
): {
  readonly token: string;
  readonly kind: 'authorization_code' | 'token';
} | null {
  if (path === '/api/auth/oauth2/revoke') {
    const token = fields.get('token');
    return token === null ? null : { token, kind: 'token' };
  }
  if (path !== '/api/auth/oauth2/token') return null;
  const grant = fields.get('grant_type');
  if (grant === 'authorization_code') {
    const token = fields.get('code');
    return token === null ? null : { token, kind: 'authorization_code' };
  }
  if (grant === 'refresh_token') {
    const token = fields.get('refresh_token');
    return token === null ? null : { token, kind: 'token' };
  }
  return null;
}

/** Reads the identifier only after the provider has authenticated these credentials. */
export function basicClientId(value: string | null): string | null {
  if (value === null || !/^Basic /i.test(value)) return null;
  try {
    return decodeURIComponent(
      Buffer.from(value.slice(6), 'base64').toString('utf8').split(':')[0] ??
        '',
    );
  } catch {
    return null;
  }
}

function targetInvalid(fields: URLSearchParams, resource: string): boolean {
  return (
    fields.has('resource') &&
    (fields.get('resource') !== resource ||
      fields.getAll('resource').length !== 1)
  );
}

function scopeInvalid(fields: URLSearchParams): boolean {
  return fields.has('scope') && !oauthScopeAllowed(fields.get('scope') ?? '');
}

function tokenRefusal(
  fields: URLSearchParams,
  resource: string,
): ProtocolResult | null {
  const grant = fields.get('grant_type');
  if (
    (grant === 'authorization_code' && fields.has('refresh_token')) ||
    (grant === 'refresh_token' && fields.has('code'))
  )
    return oauthFailure('invalid_request');
  if (fields.has('client_assertion') || fields.has('client_assertion_type'))
    return oauthFailure('invalid_client');
  if (!oauthGrantTypes.some((known) => known === grant))
    return oauthFailure('unsupported_grant_type');
  if (targetInvalid(fields, resource)) return oauthFailure('invalid_target');
  return scopeInvalid(fields) ? oauthFailure('invalid_scope') : null;
}

function registrationRefusal(
  fields: URLSearchParams,
  request: FastifyRequest,
): ProtocolResult | null {
  if (request.headers.authorization !== undefined)
    return oauthFailure('invalid_request');
  return fields.has('token_endpoint_auth_method') &&
    !['none', 'client_secret_basic', 'client_secret_post'].includes(
      fields.get('token_endpoint_auth_method') ?? '',
    )
    ? oauthFailure('invalid_client_metadata')
    : null;
}

function authorizationRefusal(
  fields: URLSearchParams,
  resource: string,
): ProtocolResult | null {
  if (targetInvalid(fields, resource)) return oauthFailure('invalid_target');
  if (
    fields.get('code_challenge_method') !== 'S256' ||
    !/^[A-Za-z0-9_-]{43}$/.test(fields.get('code_challenge') ?? '')
  )
    return oauthFailure('invalid_request');
  return scopeInvalid(fields) ? oauthFailure('invalid_scope') : null;
}

function consentRefusal(
  fields: URLSearchParams,
  resource: string,
): ProtocolResult | null {
  const query = new URLSearchParams(fields.get('oauth_query') ?? '');
  if (
    query.get('resource') !== resource ||
    query.getAll('resource').length !== 1
  )
    return oauthFailure('invalid_target');
  if (query.get('code_challenge_method') !== 'S256')
    return oauthFailure('invalid_request');
  return fields.has('scope') &&
    !oauthConsentScopeAllowed(
      query.get('scope') ?? '',
      fields.get('scope') ?? '',
    )
    ? oauthFailure('invalid_scope')
    : null;
}

/** The deployment accepts this MCP resource, these grants, and S256 only. */
export function oauthRequestRefusal(
  config: ServerConfig,
  request: FastifyRequest,
): ProtocolResult | null {
  const path = request.url.split('?')[0] ?? '';
  const fields = oauthRequestFields(request);
  const resource = `${config.mcpOrigin}/mcp`;
  if (path.endsWith('/token')) return tokenRefusal(fields, resource);
  if (path.endsWith('/register')) return registrationRefusal(fields, request);
  if (path.endsWith('/authorize'))
    return authorizationRefusal(fields, resource);
  if (path.endsWith('/consent') || path.endsWith('/continue'))
    return consentRefusal(fields, resource);
  return null;
}

export function oauthAuthorizationRequest(
  webRequest: Request,
  resource: string,
): Request {
  if (webRequest.method !== 'GET') return webRequest;
  const url = new URL(webRequest.url);
  if (url.searchParams.has('resource')) return webRequest;
  url.searchParams.set('resource', resource);
  return new Request(url, webRequest);
}

/** No real token or hint reaches the provider on revocation. */
export function oauthRevocationAuthenticationRequest(
  original: Request,
  fields: URLSearchParams,
): Request {
  const authentication = new URLSearchParams(fields);
  authentication.set('token', randomBytes(32).toString('base64url'));
  authentication.delete('token_type_hint');
  return new Request(original.url, {
    method: 'POST',
    headers: original.headers,
    body: authentication.toString(),
  });
}

/** Pin the provider outcomes that occur only after client authentication. */
export function oauthRevocationAuthenticationSucceeded(
  status: number,
  value: unknown,
): boolean {
  if (status === 200) return true;
  if (status !== 400 || value === null || typeof value !== 'object')
    return false;
  const fields = Object.fromEntries(Object.entries(value));
  return (
    fields.error === 'unsupported_token_type' ||
    (fields.error === 'invalid_request' &&
      fields.error_description === 'token not found')
  );
}

/** DCR is the unowned installation registry. A browser session grants it no owner. */
export function publicOAuthRegistrationRequest(original: Request): Request {
  const headers = new Headers(original.headers);
  headers.delete('cookie');
  return new Request(original, { headers });
}
