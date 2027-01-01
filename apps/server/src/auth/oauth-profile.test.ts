import assert from 'node:assert/strict';
import test from 'node:test';
import { oauthProvider } from '@better-auth/oauth-provider';
import Fastify from 'fastify';
import pg from 'pg';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import {
  boundedOAuthFetch,
  oauthRoutes,
  oauthMetadataPath,
} from './better-auth.ts';
import { adaptOAuthProvider } from './oauth-provider-adapter.ts';
import { repeatRefresh, tokenLimitKey } from './protocol/oauth-tokens.ts';
import { loadServerConfig } from '../config.ts';
import { readProperty } from '../values.ts';
import {
  oauthAuthorizationRequest,
  oauthRequestCredential,
  oauthRequestRefusal,
  oauthRevocationAuthenticationRequest,
  oauthRevocationAuthenticationSucceeded,
  publicOAuthRegistrationRequest,
} from './protocol/oauth-requests.ts';

await test('the provider adapter changes only the authorize endpoint and the start', () => {
  const original = oauthProvider({
    loginPage: '/sign-in',
    consentPage: '/oauth/consent',
    disableJwtPlugin: true,
  });
  const adapted = adaptOAuthProvider(original);
  const authorize = adapted.endpoints?.oauth2Authorize;
  assert.ok(authorize);
  const { parameters: _parameters, ...openapi } =
    original.endpoints.oauth2Authorize.options.metadata.openapi;
  assert.deepEqual(authorize.options, {
    ...original.endpoints.oauth2Authorize.options,
    metadata: {
      ...original.endpoints.oauth2Authorize.options.metadata,
      openapi,
    },
  });
  assert.equal(authorize.path, original.endpoints.oauth2Authorize.path);
  assert.deepEqual(
    Object.keys(authorize),
    Object.keys(original.endpoints.oauth2Authorize),
  );
  for (const name of Object.keys(original.endpoints.oauth2Authorize))
    if (name !== 'options')
      assert.equal(
        Reflect.get(authorize, name),
        Reflect.get(original.endpoints.oauth2Authorize, name),
        name,
      );
  for (const [name, endpoint] of Object.entries(original.endpoints))
    if (name !== 'oauth2Authorize')
      assert.equal(adapted.endpoints?.[name], endpoint, name);
  for (const [name, value] of Object.entries(original))
    if (name !== 'endpoints' && name !== 'init')
      assert.equal(Reflect.get(adapted, name), value, name);
});

await test('OAuth discovery has one exact path and no OpenID path', () => {
  assert.deepEqual(
    oauthRoutes
      .filter((route) => route.path.includes('.well-known'))
      .map((route) => route.path),
    [oauthMetadataPath],
  );
});

await test('credential lookup follows only the route and grant type', () => {
  const fields = new URLSearchParams({
    code: 'code',
    refresh_token: 'refresh',
    token: 'revoke',
  });
  for (const [grant, token, kind] of [
    ['authorization_code', 'code', 'authorization_code'],
    ['refresh_token', 'refresh', 'token'],
  ]) {
    assert.ok(grant);
    fields.set('grant_type', grant);
    assert.deepEqual(oauthRequestCredential('/api/auth/oauth2/token', fields), {
      token,
      kind,
    });
    assert.deepEqual(
      oauthRequestCredential('/api/auth/oauth2/revoke', fields),
      { token: 'revoke', kind: 'token' },
    );
  }
  fields.set('grant_type', 'client_credentials');
  assert.equal(oauthRequestCredential('/api/auth/oauth2/token', fields), null);
  assert.equal(
    oauthRequestCredential('/api/auth/oauth2/authorize', fields),
    null,
  );
  for (const [grant, other] of [
    ['authorization_code', 'refresh_token'],
    ['refresh_token', 'code'],
  ]) {
    assert.ok(grant && other);
    assert.equal(
      oauthRequestCredential(
        '/api/auth/oauth2/token',
        new URLSearchParams({ grant_type: grant, [other]: 'wrong' }),
      ),
      null,
    );
  }
});

await test('the safe Node CIMD transport refuses special-use addresses', async () => {
  for (const host of [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '[::1]',
    '[::ffff:127.0.0.1]',
  ])
    await assert.rejects(async () =>
      fetchClientMetadataResource(`https://${host}/client.json`),
    );
});

await test('CIMD transport cancellation bounds a stalled lookup', async () => {
  const controller = new AbortController();
  const transport = boundedOAuthFetch(() => new Promise<Response>(() => {}));
  const pending = transport('https://client.example/client.json', {
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(() => Promise.resolve(pending));
});

await test('revocation sends one authentication request with no stored token or hint', async () => {
  const fields = new URLSearchParams({
    token: 'stored-token',
    token_type_hint: 'refresh_token',
    client_id: 'client',
    client_secret: 'secret',
  });
  const original = new Request('https://notes.example/api/auth/oauth2/revoke', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: 'Basic credential',
    },
    body: fields.toString(),
  });
  const adapted = oauthRevocationAuthenticationRequest(original, fields);
  assert.equal(adapted.url, original.url);
  assert.equal(adapted.method, original.method);
  assert.deepEqual([...adapted.headers], [...original.headers]);
  const sent = new URLSearchParams(await adapted.text());
  assert.match(sent.get('token') ?? '', /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(sent.get('token'), fields.get('token'));
  assert.equal(sent.has('token_type_hint'), false);
  for (const name of ['client_id', 'client_secret'])
    assert.equal(sent.get(name), fields.get(name));
  assert.equal(fields.get('token'), 'stored-token');
});

await test('only the exact post-authentication provider outcomes accept revocation', () => {
  assert.equal(oauthRevocationAuthenticationSucceeded(200, undefined), true);
  assert.equal(
    oauthRevocationAuthenticationSucceeded(400, {
      error: 'unsupported_token_type',
    }),
    true,
  );
  assert.equal(
    oauthRevocationAuthenticationSucceeded(400, {
      error: 'invalid_request',
      error_description: 'token not found',
    }),
    true,
  );
  for (const value of [
    { error: 'invalid_client' },
    {
      error: 'invalid_request',
      error_description: 'missing a required token for introspection',
    },
    { error: 'invalid_request' },
    null,
  ])
    assert.equal(oauthRevocationAuthenticationSucceeded(400, value), false);
  assert.equal(
    oauthRevocationAuthenticationSucceeded(500, {
      error: 'invalid_request',
      error_description: 'token not found',
    }),
    false,
  );
});

await test('public DCR removes only the cookie and keeps the exact request bytes', async () => {
  const payload =
    '{"client_name":"Claimed client","redirect_uris":["https://client.example/callback"]}';
  const original = new Request(
    'https://notes.example/api/auth/oauth2/register',
    {
      method: 'POST',
      headers: {
        cookie: 'session=secret',
        origin: 'https://notes.example',
        'content-type': 'application/json',
        'x-request-id': 'request',
      },
      body: payload,
    },
  );
  const adapted = await publicOAuthRegistrationRequest(original);
  const expected = new Headers(original.headers);
  expected.delete('cookie');
  assert.deepEqual([...adapted.headers], [...expected]);
  assert.equal(adapted.url, original.url);
  assert.equal(adapted.method, original.method);
  assert.equal(await adapted.text(), payload);
});

await test('a client that names its scopes registers with lasting access', async () => {
  const adapted = await publicOAuthRegistrationRequest(
    new Request('https://notes.example/api/auth/oauth2/register', {
      method: 'POST',
      headers: { cookie: 'session=secret', 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Client', scope: 'notes:read' }),
    }),
  );
  assert.equal(adapted.headers.get('cookie'), null);
  assert.deepEqual(await adapted.json(), {
    client_name: 'Client',
    scope: 'notes:read offline_access',
  });
});

await test('the name of an app follows the rule of key names', async () => {
  const config = loadServerConfig({
    TIDYNOTEBOOK_ORIGIN: 'https://notes.example',
    TIDYNOTEBOOK_MCP_ORIGIN: 'https://notes.example',
    TIDYNOTEBOOK_DATABASE_URL: 'postgres://test:test@127.0.0.1:1/test',
    TIDYNOTEBOOK_AUTH_DATABASE_URL: 'postgres://auth:auth@127.0.0.1:1/test',
    TIDYNOTEBOOK_STORAGE_ROOT: '/var/lib/notesapp',
    TIDYNOTEBOOK_AUTH_SECRET: 'test-secret-value-for-unit-checks',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  });
  const server = Fastify();
  server.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body),
  );
  server.post('/api/auth/oauth2/register', (request) => ({
    refused: oauthRequestRefusal(config, request)?.body ?? null,
  }));
  const refusalOf = async (client_name: string) =>
    readProperty(
      (
        await server.inject({
          method: 'POST',
          url: '/api/auth/oauth2/register',
          payload: { client_name },
        })
      ).json(),
      'refused',
    );
  assert.equal(await refusalOf('Café Notes 😀'), null);
  for (const name of ['Note\u200bApp', 'Note\nApp'])
    assert.deepEqual(await refusalOf(name), {
      error: 'invalid_client_metadata',
    });
  await server.close();
});

await test('the registration of Gemini CLI keeps each field that it sends', async () => {
  const registration = {
    client_name: 'Gemini CLI MCP Client',
    redirect_uris: ['http://localhost:38939/oauth/callback'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    scope: 'notes:read notes:write tasks:read tasks:write',
  };
  const adapted = await publicOAuthRegistrationRequest(
    new Request('https://notes.example/api/auth/oauth2/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(registration),
    }),
  );
  assert.deepEqual(await adapted.json(), {
    ...registration,
    scope: `${registration.scope} offline_access`,
    application_type: 'native',
  });
});

await test('only a client without a type and with exact loopback callbacks registers as native', async () => {
  const typeOf = async (registration: Record<string, unknown>) => {
    const adapted = await publicOAuthRegistrationRequest(
      new Request('https://notes.example/api/auth/oauth2/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(registration),
      }),
    );
    const sent: unknown = await adapted.json();
    return readProperty(sent, 'application_type');
  };
  for (const redirect_uris of [
    ['http://localhost:38939/oauth/callback'],
    ['http://127.0.0.1:7777/callback'],
    ['http://[::1]:7777/callback'],
    ['http://localhost/callback', 'http://127.0.0.1:1/'],
    ['http://localhost'],
  ])
    assert.equal(
      await typeOf({ redirect_uris }),
      'native',
      redirect_uris.join(' '),
    );

  for (const redirect_uris of [
    undefined,
    [],
    'http://localhost:7777/callback',
    [7777],
    ['http://localhost:7777/callback', 'https://client.example/callback'],
    ['http://localhost:7777/callback', 'http://client.example/callback'],
    ['http://localhost:7777/callback', 'com.example.app:/callback'],
    ['http://client.example/callback'],
    ['https://localhost:7777/callback'],
    ['http://localhost.client.example/callback'],
    ['http://localhost.:7777/callback'],
    ['http://notlocalhost:7777/callback'],
    ['http://localhost@client.example/callback'],
    ['http://localhost:7777@client.example/callback'],
    ['http://localhost\\@client.example/callback'],
    ['http://127.0.0.1.client.example/callback'],
    ['http://127.0.0.2:7777/callback'],
    ['http://client.example/http://localhost:7777/callback'],
    ['http://localhost/\u0000'],
    ['http://localhost:7777/callback\n'],
  ])
    assert.equal(
      await typeOf({ redirect_uris }),
      undefined,
      JSON.stringify(redirect_uris),
    );

  assert.equal(
    await typeOf({
      application_type: 'web',
      redirect_uris: ['http://localhost:7777/callback'],
    }),
    'web',
  );
});

await test('an authorization asks for lasting access when the client can have it', async () => {
  const resource = 'https://mcp.example/mcp';
  const forwarded = async (scope: string | null, allowed: boolean) => {
    const query = new URLSearchParams({ client_id: 'client', resource });
    if (scope !== null) query.set('scope', scope);
    const request = await oauthAuthorizationRequest(
      new Request(
        `https://notes.example/api/auth/oauth2/authorize?${query.toString()}`,
      ),
      resource,
      (clientId, wanted) =>
        Promise.resolve(
          allowed && clientId === 'client' && wanted === 'offline_access',
        ),
    );
    return new URL(request.url).searchParams.get('scope');
  };
  assert.equal(
    await forwarded('notes:read', true),
    'notes:read offline_access',
  );
  assert.equal(
    await forwarded('notes:read offline_access', true),
    'notes:read offline_access',
  );
  assert.equal(await forwarded('notes:read', false), 'notes:read');
  assert.equal(await forwarded(null, true), null);
});

await test('people behind one address do not share the limit of a known grant', () => {
  const address = '192.0.2.1';
  const first = { client_id: 'client', user_id: 'first' };
  const second = { client_id: 'client', user_id: 'second' };
  assert.notEqual(
    tokenLimitKey(address, first),
    tokenLimitKey(address, second),
  );
  assert.equal(
    tokenLimitKey(address, first),
    tokenLimitKey('192.0.2.2', first),
  );
  assert.equal(tokenLimitKey(address, null), 'oauth-token:192.0.2.1');
  assert.doesNotMatch(tokenLimitKey(address, first), /client|first/);
});

await test('only a reuse of a token by its own client ends the connection', async () => {
  const statements: string[] = [];
  const client = Object.assign(new pg.Client(), { release: () => undefined });
  Object.defineProperty(client, 'query', {
    value: (text: string) => {
      statements.push(text);
      return Promise.resolve({ rows: [] });
    },
  });
  const refused = () =>
    Promise.resolve(
      Response.json(
        { error: 'invalid_grant', error_description: 'invalid refresh token' },
        { status: 400 },
      ),
    );
  const outcome = async (
    kind: 'repeat' | 'unreceived' | 'reuse',
    presented: string,
    run: () => Promise<Response>,
  ) => {
    const { outcome: result } = await repeatRefresh(
      {
        webRequest: new Request('https://notes.example/api/auth/oauth2/token'),
        fields: new URLSearchParams({ client_id: presented }),
      },
      {
        kind,
        id: 'token',
        client_id: 'client',
        user_id: 'user',
        rotated_at: new Date(),
      },
      client,
      run,
    );
    return [
      result,
      statements
        .splice(0)
        .some((text) => text.includes('delete from auth_oauth_consent')),
    ];
  };
  const answered = () => Promise.resolve(Response.json({}));
  assert.deepEqual(await outcome('reuse', 'client', refused), [
    'disconnected',
    true,
  ]);
  assert.deepEqual(await outcome('reuse', 'other', refused), [
    'refused',
    false,
  ]);
  assert.deepEqual(await outcome('repeat', 'client', refused), [
    'refused',
    false,
  ]);
  assert.deepEqual(await outcome('repeat', 'client', answered), [
    'repeated',
    false,
  ]);
  assert.deepEqual(await outcome('unreceived', 'client', answered), [
    'restarted',
    false,
  ]);
});
