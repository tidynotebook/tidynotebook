/**
 * Prints the version of each platform: the files of this repository, the live
 * app, the live API description and the live MCP server. It fails when one
 * number differs, when one place gives no version, or when the app and the MCP
 * server are not the same build of the release.
 *
 *   node tools/release/platform-versions.mjs [--sign-in] [APP_URL MCP_URL]
 *
 * The MCP server tells its version only to a person who signed in. Without
 * `--sign-in`, it is the only place that can stay unread. With it, the command
 * prints an address to open in a browser, asks for read access to notes, and
 * revokes its token before it ends. The entry "Tidy Notebook version check"
 * stays in Settings, API keys and apps, until the person revokes it.
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import {
  appVersionNumber,
  appVersionPattern,
} from '../../packages/core/src/app-version.ts';
import mcp from '../../integrations/tidy-notebook/mcp.json' with { type: 'json' };
import { record, root } from '../workspace.mjs';
import { appNumber, places } from './app-version.mjs';

const apiDescription = 'https://docs.tidynotebook.com/api/openapi.json';
const clientName = 'Tidy Notebook version check';
const scope = 'notes:read';
const answerMs = 30_000;
const signInMs = 5 * 60_000;

/** @param {string | URL} url @param {RequestInit} [init] */
async function ask(url, init) {
  const reply = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(answerMs),
  });
  assert.ok(reply.ok, `${String(url)} answered ${String(reply.status)}.`);
  return reply;
}

/** The version in the document of the app. @param {string} html */
export function pageVersion(html) {
  return /<html\b[^>]*\bdata-version="([^"]*)"/.exec(html)?.[1] ?? null;
}

/** The version in the answer to `initialize`, as JSON or as an event stream.
 * @param {string} body */
export function serverVersion(body) {
  const text = /^data: (\{.*\})$/m.exec(body)?.[1] ?? body;
  const { version } = record(
    record(record(JSON.parse(text)).result).serverInfo,
  );
  return typeof version === 'string' ? version : null;
}

/** Gets one access token through the browser of the person.
 * @param {string} auth @param {string} resource */
async function signIn(auth, resource) {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  try {
    const address = listener.address();
    assert.ok(address !== null && typeof address === 'object');
    const redirect = `http://127.0.0.1:${String(address.port)}/callback`;
    const client = record(
      await (
        await ask(`${auth}/oauth2/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            client_name: clientName,
            redirect_uris: [redirect],
            token_endpoint_auth_method: 'none',
            grant_types: ['authorization_code'],
            response_types: ['code'],
            scope,
          }),
        })
      ).json(),
    );
    const clientId = String(client.client_id);
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(16).toString('base64url');
    const authorize = new URL(`${auth}/oauth2/authorize`);
    authorize.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect,
      response_type: 'code',
      scope,
      state,
      resource,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString();
    process.stderr.write(
      `Open this address and allow the access:\n${authorize.href}\n`,
    );
    /** @type {PromiseWithResolvers<string>} */
    const code = Promise.withResolvers();
    listener.on('request', (request, response) => {
      const { pathname, searchParams } = new URL(request.url ?? '/', redirect);
      if (pathname !== '/callback' || searchParams.get('state') !== state) {
        response.writeHead(404).end();
        return;
      }
      response.end('You can close this page.');
      const value = searchParams.get('code');
      if (value === null) code.reject(new Error('The access was not allowed.'));
      else code.resolve(value);
    });
    const timer = setTimeout(
      () => code.reject(new Error('Nobody signed in within 5 minutes.')),
      signInMs,
    );
    const granted = await code.promise.finally(() => clearTimeout(timer));
    const token = record(
      await (
        await ask(`${auth}/oauth2/token`, {
          method: 'POST',
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code: granted,
            client_id: clientId,
            redirect_uri: redirect,
            code_verifier: verifier,
            resource,
          }),
        })
      ).json(),
    ).access_token;
    assert.ok(typeof token === 'string');
    return { token, clientId };
  } finally {
    listener.closeAllConnections();
    listener.close();
  }
}

/** @param {string} auth @param {string} url */
async function liveServerVersion(auth, url) {
  const { token, clientId } = await signIn(auth, url);
  try {
    const reply = await ask(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'version-check', version: '1' },
        },
      }),
    });
    return serverVersion(await reply.text());
  } finally {
    await ask(`${auth}/oauth2/revoke`, {
      method: 'POST',
      body: new URLSearchParams({ token, client_id: clientId }),
    });
  }
}

/** @param {unknown} error */
function reason(error) {
  if (!(error instanceof Error)) return String(error);
  const { cause } = error;
  const code = record(cause ?? {}).code;
  return typeof code === 'string'
    ? `${error.message} (${code})`
    : error.message;
}

/**
 * Why a file does not have the version, or `null` when it has.
 *
 * @param {readonly string[]} found @param {number} count @param {string} expected
 */
export function fileProblem(found, count, expected) {
  if (found.some((one) => one !== expected)) return `expected ${expected}`;
  return found.length === count
    ? null
    : `${String(found.length)} of ${String(count)} places`;
}

/**
 * Why a live server is not the release, or `null` when it is.
 *
 * @param {string} version
 * @param {string} expected
 * @param {string | null} [other] The version text of the other live server.
 */
export function buildProblem(version, expected, other = null) {
  if (!appVersionPattern.test(version)) return 'not a version text';
  if (appVersionNumber(version) !== expected) return `expected ${expected}`;
  if (version.includes('+main.')) return 'a build of main, not the release';
  return other === null || other === version
    ? null
    : `not the same build as ${other}`;
}

/**
 * What the command prints for one place, and its version when it is correct.
 * No version and no answer are never correct.
 *
 * @param {() => string | null | Promise<string | null>} read
 * @param {(version: string) => string | null} problemOf
 */
export async function outcome(read, problemOf) {
  try {
    const version = await read();
    if (version === null || version === '')
      return { text: 'no version', same: false };
    const problem = problemOf(version);
    return problem === null
      ? { text: version, same: true }
      : { text: `${version} (${problem})`, same: false };
  } catch (error) {
    return { text: `not read: ${reason(error)}`, same: false };
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const withSignIn = args[0] === '--sign-in';
  const [
    app = 'https://app.tidynotebook.com',
    server = mcp.mcpServers['tidy-notebook'].url,
    ...extra
  ] = args.slice(withSignIn ? 1 : 0);
  assert.ok(
    extra.length === 0 && ![app, server].some((url) => url.startsWith('-')),
    'Use node tools/release/platform-versions.mjs [--sign-in] [APP_URL MCP_URL].',
  );
  const expected = appNumber();
  const width = Math.max(
    ...[...places.map(({ path }) => path), app, apiDescription, server].map(
      (name) => name.length,
    ),
  );
  /** @type {string[]} */
  const different = [];
  /** @param {string} name @param {string} text */
  const print = (name, text) =>
    process.stdout.write(`${name.padEnd(width)}  ${text}\n`);
  /** @param {string} name @param {Parameters<typeof outcome>} place */
  const compare = async (name, ...place) => {
    const { text, same } = await outcome(...place);
    print(name, text);
    if (!same) different.push(name);
  };

  for (const { path, pattern, count } of places) {
    const found = readFileSync(join(root, path), 'utf8').match(pattern) ?? [];
    await compare(
      path,
      () => [...new Set(found)].join(', '),
      () => fileProblem(found, count, expected),
    );
  }
  /** @type {string | null} */
  let appText = null;
  await compare(
    app,
    async () => {
      appText = pageVersion(await (await ask(app)).text());
      return appText;
    },
    (version) => buildProblem(version, expected),
  );
  await compare(
    apiDescription,
    async () => {
      const { version } = record(
        record(await (await ask(apiDescription)).json()).info,
      );
      return typeof version === 'string' ? version : null;
    },
    (version) => (version === expected ? null : 'docs not deployed yet'),
  );
  if (withSignIn) {
    await compare(
      server,
      () => liveServerVersion(`${new URL(app).origin}/api/auth`, server),
      (version) => buildProblem(version, expected, appText),
    );
    process.stderr.write(
      `To remove the access, open Settings, API keys and apps, and revoke "${clientName}".\n`,
    );
  } else print(server, 'not read, use --sign-in');

  if (different.length > 0) {
    process.stderr.write(
      `These places do not have ${expected}: ${different.join(', ')}\n`,
    );
    process.exitCode = 1;
  } else
    process.stdout.write(
      withSignIn
        ? `All places have ${expected}.\n`
        : `All places but the MCP server have ${expected}.\n`,
    );
}
