import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, hkdfSync, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { Socket } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import pg from 'pg';
import type { LightMyRequestResponse } from 'fastify';
import { syncNoticesProtocol } from '@tidynotebook/api-client';
import {
  operations,
  responseValidator,
  type OperationEntry,
} from '@tidynotebook/api-contract';
import {
  authRoutes,
  bootstrapOwner,
  createApp,
  createVerificationTokens,
  loadServerConfig,
} from '@tidynotebook/server';
import { createDisposableDatabase, openSession } from './support/database.ts';
import { testEnvironment } from './support/server.ts';

type Fault = {
  readonly mode: '57P01' | 'disconnect' | '42601' | '55P03' | 'observe';
  readonly match?: (sql: string) => boolean;
  hit: boolean;
  client?: pg.Client;
  queue?: (pool: pg.Pool, submit: () => unknown) => Promise<unknown>;
};

const failure = new AsyncLocalStorage<Fault>();

function raiseSqlState(
  code: Exclude<Fault['mode'], 'disconnect' | 'observe'>,
): string {
  return `do $$ begin raise exception using errcode = '${code}'; end $$`;
}

function stopQueries(t: TestContext) {
  const poolQuery: unknown = Reflect.get(pg.Pool.prototype, 'query');
  assert.ok(typeof poolQuery === 'function');
  t.mock.method(
    pg.Pool.prototype,
    'query',
    function (this: pg.Pool, ...args: unknown[]) {
      const active = failure.getStore();
      const input = args[0];
      const sql = typeof input === 'string' ? input : field(input, 'text');
      if (
        active?.mode === '57P01' &&
        active.queue !== undefined &&
        !active.hit &&
        typeof sql === 'string' &&
        active.match?.(sql) === true
      ) {
        // Bind the fault to the submitted query before checkout can change context.
        active.hit = true;
        const callback = args.at(-1);
        const statement = raiseSqlState(active.mode);
        return active.queue(this, () =>
          Reflect.apply(
            poolQuery,
            this,
            typeof callback === 'function'
              ? [statement, callback]
              : [statement],
          ),
        );
      }
      return Reflect.apply(poolQuery, this, args);
    },
  );
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const active = failure.getStore();
      const input = args[0];
      const sql = typeof input === 'string' ? input : field(input, 'text');
      const callback = args.at(-1);
      if (
        active === undefined ||
        active.hit ||
        typeof sql !== 'string' ||
        active.match?.(sql) === false ||
        typeof callback !== 'function'
      )
        return Reflect.apply(query, this, args);
      active.hit = true;
      active.client = this;
      if (active.mode === 'observe') return Reflect.apply(query, this, args);
      if (active.mode === 'disconnect') {
        const socket = field(field(this, 'connection'), 'stream');
        assert.ok(socket instanceof Socket);
        const result: unknown = Reflect.apply(query, this, [
          'select 1',
          callback,
        ]);
        socket.destroy();
        return result;
      }
      return Reflect.apply(query, this, [raiseSqlState(active.mode), callback]);
    },
  );
}

function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === 'object'
    ? Reflect.get(value, key)
    : undefined;
}

type Route = {
  readonly method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly path: string;
  readonly operation?: OperationEntry;
};

function httpMethod(method: string): Route['method'] {
  const upper = method.toUpperCase();
  switch (upper) {
    case 'GET':
    case 'HEAD':
    case 'POST':
    case 'PUT':
    case 'PATCH':
    case 'DELETE':
      return upper;
    default:
      throw new Error(`Unexpected HTTP method ${upper}.`);
  }
}

function bodyOf(
  operation: OperationEntry | undefined,
  value: Readonly<Record<string, unknown>>,
): string | undefined {
  switch (operation?.request.bodyMediaType) {
    case 'application/json':
      return JSON.stringify(value);
    case 'application/x-www-form-urlencoded':
      return new URLSearchParams(
        Object.entries(value).map(([name, item]) => [name, String(item)]),
      ).toString();
    case 'application/octet-stream':
      return 'test bytes';
    case 'multipart/form-data':
      return '--db-fault--\r\n';
    case null:
    case undefined:
      return undefined;
  }
}

await test(
  'each registered HTTP route preserves database connection failures',
  { timeout: 75_000 },
  async (t) => {
    await using cleanup = new AsyncDisposableStack();
    const database = await createDisposableDatabase();
    cleanup.defer(() => database.destroy());
    const root = await mkdtemp(join(tmpdir(), 'tidynotebook-db-routes-'));
    cleanup.defer(() => rm(root, { recursive: true, force: true }));
    const email = 'route-faults@notes.invalid';
    const password = 'route-fault-test-password-123456';
    const operator = 'route-fault-operator-token-0123456789abcd';
    const challengePath = '/.well-known/openai-apps-challenge';
    const challengeToken = 'test-openai-challenge';
    const config = loadServerConfig({
      ...testEnvironment(root),
      TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
      TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
      TIDYNOTEBOOK_MCP_ORIGIN: 'https://mcp.notes.invalid',
      TIDYNOTEBOOK_OPENAI_APPS_CHALLENGE: challengeToken,
      TIDYNOTEBOOK_OPERATOR_TOKEN: operator,
      TIDYNOTEBOOK_RATE_LIMIT_MAX: '2000',
      TIDYNOTEBOOK_BREACH_CHECK: 'off',
    });
    await bootstrapOwner({
      config,
      email,
      password,
      name: 'Route fault tests',
    });
    const app = await createApp(config, { webDist: null });
    cleanup.defer(() => app.close());
    await app.ready();

    const origin = config.origin;
    const signedIn = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin },
      payload: { email, password },
    });
    assert.equal(signedIn.statusCode, 200, signedIn.body);
    const cookies = signedIn.cookies
      .filter((entry) => entry.value !== '')
      .map(({ name, value }) => `${name}=${value}`)
      .join('; ');
    assert.ok(cookies);
    const workspace = await app.inject({
      url: '/api/workspaces',
      headers: { cookie: cookies },
    });
    const workspaces: unknown = field(workspace.json(), 'workspaces');
    assert.ok(Array.isArray(workspaces));
    const workspaceId = field(workspaces[0], 'workspaceId');
    assert.equal(typeof workspaceId, 'string');
    const resource = 'https://mcp.notes.invalid/mcp';
    const registration = await app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/register',
      payload: {
        redirect_uris: ['https://client.example/callback'],
        token_endpoint_auth_method: 'none',
      },
    });
    assert.equal(registration.statusCode, 201, registration.body);
    const clientId = field(registration.json(), 'client_id');
    assert.equal(typeof clientId, 'string');
    const oauthQuery = new URLSearchParams({
      client_id: String(clientId),
      redirect_uri: 'https://client.example/callback',
      response_type: 'code',
      code_challenge: 'a'.repeat(43),
      code_challenge_method: 'S256',
      scope: 'notes:read',
      resource,
    }).toString();
    const id = randomUUID();
    const key = Buffer.from(
      hkdfSync('sha256', config.authSecret, 'notesapp', 'web push receipt', 32),
    );
    const receipt = `${id}.${createHmac('sha256', key).update(id).digest('base64url')}`;
    const verification = createVerificationTokens(config.authSecret).issue(
      id,
      new Date(Date.now() + 60_000),
      null,
    );
    const token = 'a'.repeat(43);

    const routes: Route[] = operations.map((operation) => ({
      method: httpMethod(operation.method),
      path: operation.path,
      operation,
    }));
    for (const route of authRoutes) {
      if (
        app.hasRoute({ method: route.method, url: route.path }) &&
        !routes.some(
          ({ method, path }) => method === route.method && path === route.path,
        )
      )
        routes.push({ method: route.method, path: route.path });
    }
    routes.push({ method: 'GET', path: '/health/reminders' });
    routes.push({ method: 'GET', path: challengePath });
    const routerPath = (path: string) => path.replaceAll(/\{(\w+)\}/g, ':$1');
    for (const route of [...routes]) {
      if (
        route.method === 'GET' &&
        app.hasRoute({ method: 'HEAD', url: routerPath(route.path) }) &&
        !routes.some(
          ({ method, path }) => method === 'HEAD' && path === route.path,
        )
      )
        routes.push({ ...route, method: 'HEAD' });
    }
    const registered = [
      ...app
        .printRoutes({ commonPrefix: false })
        .matchAll(/\(([A-Z]+(?:, [A-Z]+)*)\)/g),
    ].reduce((count, match) => count + (match[1]?.split(', ').length ?? 0), 0);
    assert.equal(
      routes.length,
      registered,
      'Every method mounted by Fastify must be in the audit.',
    );

    const noDatabase: Readonly<Record<string, string>> = {
      '/api/health': 'Liveness has no database dependency.',
      '/health': 'Liveness has no database dependency.',
      '/health/reminders': 'The response reads a cached background probe.',
      'GET /published/{token}/report':
        'The report form is rendered without a database lookup.',
      'HEAD /published/{token}/report':
        'The report form is rendered without a database lookup.',
      'HEAD /api/auth/oauth2/authorize':
        'The OAuth provider only dispatches the GET authorization operation.',
      '/api/sync/protocol':
        'The response describes the supported protocol versions.',
      '/.well-known/oauth-protected-resource':
        'The response describes configured MCP metadata.',
      '/.well-known/oauth-protected-resource/mcp':
        'The response describes configured MCP metadata.',
      [challengePath]: 'The response reads the configured public token.',
    };

    const values: Readonly<Record<string, Readonly<Record<string, unknown>>>> =
      {
        continueOAuthAuthorization: { oauth_query: oauthQuery, selected: true },
        createOwner: { email, password },
        exchangeOAuthToken: {
          grant_type: 'authorization_code',
          code: token,
          code_verifier: 'b'.repeat(43),
          client_id: clientId,
          redirect_uri: 'https://client.example/callback',
          resource,
        },
        giveOAuthConsent: { accept: true, oauth_query: oauthQuery },
        openPublishedPage: { password },
        registerAccount: { invitation: token, password },
        readWorkspaceInvite: { invitation: token },
        recordNotificationReceipt: { receipt },
        registerOAuthClient: {
          redirect_uris: ['https://client.example/callback'],
          token_endpoint_auth_method: 'none',
        },
        reportPublishedLink: { reason: 'other' },
        requestPasswordReset: { email },
        resetPassword: { token, newPassword: password },
        revokeOAuthToken: { token, client_id: clientId },
        serveMcp: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        signInWithPassword: { email, password },
        signUpAccount: {
          email,
          password,
          proof: { challenge: token, solution: '0' },
        },
        startWorkspaceImport: { size: 512 },
        unlockPublishedLink: { password },
        verifyAddress: { token: verification },
      };

    async function inject(
      route: Route,
      extraHeaders: Record<string, string> = {},
    ): Promise<LightMyRequestResponse> {
      const { method, path, operation } = route;
      const name = operation?.id ?? '';
      const address = path.replaceAll(
        /\{(\w+)\}/g,
        (_placeholder, parameter: string) => {
          if (parameter === 'workspaceId') return String(workspaceId);
          if (parameter === 'token') return token;
          if (parameter === 'document') return 'terms';
          if (parameter === 'partNumber') return '1';
          return id;
        },
      );
      const query =
        name === 'getOAuthClient'
          ? `?client_id=${encodeURIComponent(String(clientId))}`
          : path.endsWith('/authorize')
            ? `?${oauthQuery}`
            : '';
      const headers: Record<string, string> = {
        origin,
        cookie: cookies,
        ...extraHeaders,
      };
      if (operation?.security.some((entry) => 'operatorToken' in entry))
        headers.authorization = `Bearer ${operator}x`;
      if (path === '/mcp') headers.authorization = `Bearer ${token}`;
      if (path === challengePath) headers.host = 'mcp.notes.invalid';
      if (name === 'openSyncNotices')
        Object.assign(headers, {
          connection: 'upgrade',
          upgrade: 'websocket',
          'sec-websocket-protocol': syncNoticesProtocol,
          'sec-websocket-version': '13',
          'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        });
      const contentType = operation?.request.bodyMediaType;
      if (contentType)
        headers['content-type'] =
          contentType === 'multipart/form-data'
            ? 'multipart/form-data; boundary=db-fault'
            : contentType;
      const payload = bodyOf(operation, values[name] ?? {});
      return await app.inject({
        method,
        url: `${address}${query}`,
        headers,
        ...(payload === undefined ? {} : { payload }),
      });
    }

    stopQueries(t);
    for (const [label, suffix, relation] of [
      [
        'authorize resource validation',
        '/oauth2/authorize',
        'auth_oauth_resource',
      ],
      ['public client lookup', '/oauth2/public-client', 'auth_oauth_client'],
    ] as const) {
      await t.test(`OAuth ${label} reports a storage fault`, async () => {
        const route = routes.find(
          ({ method, path }) => method === 'GET' && path.endsWith(suffix),
        );
        assert.ok(route);
        const fault: Fault = {
          mode: '57P01',
          match: (sql) => sql.includes(`"${relation}"`),
          hit: false,
        };
        const result = await failure.run(fault, () =>
          inject(route, { accept: 'application/json' }),
        );
        assert.ok(fault.hit, `the provider must read ${relation}`);
        assert.equal(result.statusCode, 503, result.body);
        assert.equal(field(result.json(), 'error'), 'temporarily_unavailable');
      });
    }
    await t.test(
      'OAuth session lookup reports shutdown on a reused connection',
      async () => {
        const route = routes.find(
          ({ method, operation }) =>
            method === 'GET' && operation?.id === 'getOAuthClient',
        );
        assert.ok(route);
        const match = (sql: string) => sql.includes('"auth_session"');
        const warm: Fault = { mode: 'observe', match, hit: false };
        const healthy = await failure.run(warm, () => inject(route));
        assert.equal(healthy.statusCode, 200, healthy.body);
        assert.ok(warm.client);

        const outage: Fault = { mode: '57P01', match, hit: false };
        const down = await failure.run(outage, () => inject(route));
        assert.ok(outage.hit);
        assert.equal(outage.client, warm.client);
        assert.equal(down.statusCode, 503, down.body);
        assert.equal(field(down.json(), 'error'), 'temporarily_unavailable');

        const outsideRequest = AsyncLocalStorage.snapshot();
        let waitedForCheckout = false;
        const nextShutdown: Fault = {
          mode: '57P01',
          match,
          hit: false,
          queue: async (pool, submit) => {
            const held = await Promise.all(
              Array.from({ length: pool.options.max ?? 5 }, () =>
                pool.connect(),
              ),
            );
            let pending: unknown;
            try {
              const alreadyWaiting = pool.waitingCount;
              pending = submit();
              waitedForCheckout = pool.waitingCount === alreadyWaiting + 1;
            } finally {
              outsideRequest(() => {
                for (const client of held) client.release();
              });
            }
            return await Promise.resolve(pending);
          },
        };
        const [failed, healthyAgain] = await Promise.all([
          failure.run(nextShutdown, () => inject(route)),
          inject(route),
        ]);
        assert.ok(waitedForCheckout);
        assert.ok(nextShutdown.hit);
        assert.equal(failed.statusCode, 503, failed.body);
        assert.equal(field(failed.json(), 'error'), 'temporarily_unavailable');
        assert.equal(healthyAgain.statusCode, 200, healthyAgain.body);
      },
    );
    const findings: string[] = [];
    const untested = new Set<string>();
    let covered = 0;
    for (const route of routes) {
      const label = `${route.method} ${route.path}`;
      const excluded = noDatabase[label] ?? noDatabase[route.path];
      let passed = true;
      for (const mode of ['57P01', 'disconnect'] as const) {
        const fault: Fault = {
          mode,
          hit: false,
          ...(route.method === 'GET' && route.operation?.id === 'getOAuthClient'
            ? { match: (sql: string) => sql.includes('"auth_session"') }
            : {}),
        };
        const result = await failure.run(
          fault,
          async () => await inject(route),
        );
        if (excluded !== undefined) {
          assert.equal(fault.hit, false, label);
          if (route.path === challengePath) {
            assert.equal(result.statusCode, 200, label);
            assert.equal(
              result.body,
              route.method === 'GET' ? challengeToken : '',
              label,
            );
          }
          untested.add(`${label}: ${excluded}`);
          passed = false;
          continue;
        }
        if (!fault.hit || result.statusCode !== 503) {
          findings.push(
            `${label} ${mode}: ${String(result.statusCode)}, fault ${fault.hit ? 'reached' : 'not reached'}`,
          );
          passed = false;
          continue;
        }
        if (route.method === 'HEAD' && result.body === '') continue;
        const answer: unknown = result.json();
        const media =
          String(result.headers['content-type']).split(';', 1)[0] ?? '';
        const operation = route.operation;
        if (operation !== undefined)
          assert.equal(
            responseValidator(operation.id, 503, media)?.(answer),
            true,
            label,
          );
        if (route.path.includes('/oauth2/'))
          assert.equal(
            field(answer, 'error'),
            'temporarily_unavailable',
            label,
          );
        else if (route.path !== '/mcp' && !route.path.endsWith('/ready'))
          assert.equal(field(answer, 'code'), 'storage_unavailable', label);
      }
      if (passed) covered += 1;
    }
    t.diagnostic(
      `${covered}/${routes.length} registered HTTP methods covered in both fault modes. ${[...untested].join(' ')}`,
    );
    const importStart = routes.find(
      ({ operation }) => operation?.id === 'startWorkspaceImport',
    );
    assert.ok(importStart);
    await t.test(
      'import start waits for a healthy session lock beyond the control query limit',
      async () => {
        const account = await app.inject({
          url: '/api/account',
          headers: { cookie: cookies },
        });
        const accountId = field(account.json(), 'accountId');
        assert.ok(typeof accountId === 'string');
        const held = await openSession(database.migrationUrl);
        try {
          await held.query('select pg_advisory_lock(hashtext($1)::bigint)', [
            `notesapp:serial:import-start:${accountId}`,
          ]);
          const started = Promise.withResolvers<void>();
          const observe: Fault = {
            mode: 'observe',
            match: (sql) => {
              if (!sql.startsWith('select pg_advisory_lock(hashtext'))
                return false;
              started.resolve();
              return true;
            },
            hit: false,
          };
          const pending = failure.run(observe, () => inject(importStart));
          await Promise.race([
            started.promise,
            pending.then((answer) => assert.fail(answer.body)),
          ]);
          await delay(1150);
          await held.query('select pg_advisory_unlock_all()');
          const result = await pending;
          assert.equal(result.statusCode, 201, result.body);
        } finally {
          await held.close();
        }
      },
    );
    for (const [mode, sql, status, code] of [
      ['42601', "set_config('lock_timeout'", 500, 'internal_error'],
      ['42601', 'pg_advisory_lock(hashtext', 500, 'internal_error'],
      ['55P03', 'pg_advisory_lock(hashtext', 429, 'archive_job_running'],
    ] as const) {
      const fault: Fault = {
        mode,
        match: (text) => text.includes(sql),
        hit: false,
      };
      const result = await failure.run(
        fault,
        async () => await inject(importStart),
      );
      if (status === 429)
        assert.match(String(result.headers['retry-after']), /^\d+$/);
      if (
        !fault.hit ||
        result.statusCode !== status ||
        field(result.json(), 'code') !== code
      )
        findings.push(
          `Import lock ${mode} on ${sql}: expected ${status} ${code}, received ${result.statusCode} ${result.body}`,
        );
    }
    assert.equal(findings.length, 0, findings.join('\n'));
  },
);
