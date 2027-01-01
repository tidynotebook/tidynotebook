/**
 * Prints the version of each platform: the files of this repository, the live
 * app and the live MCP server. It fails when their numbers differ.
 *
 *   node tools/release/platform-versions.mjs [--sign-in] [APP_URL MCP_URL]
 *
 * The MCP server tells its version only to a person who signed in. With
 * `--sign-in`, the command prints an address to open in a browser. It asks for
 * read access to notes, and gives the access back before it ends.
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { appVersionNumber } from '../../packages/core/src/app-version.ts';
import mcp from '../../integrations/tidy-notebook/mcp.json' with { type: 'json' };
import { record, root } from '../workspace.mjs';
import { appNumber, places } from './app-version.mjs';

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
  return String(version);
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
            client_name: 'Tidy Notebook version check',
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

if (import.meta.main) {
  const args = process.argv.slice(2);
  const withSignIn = args[0] === '--sign-in';
  const [
    app = 'https://app.tidynotebook.com',
    server = mcp.mcpServers['tidy-notebook'].url,
    ...extra
  ] = args.slice(withSignIn ? 1 : 0);
  assert.ok(
    extra.length === 0,
    'Use node tools/release/platform-versions.mjs [--sign-in] [APP_URL MCP_URL].',
  );
  /** @type {[string, string | null][]} */
  const versions = places.map(({ path, pattern }) => [
    path,
    [...new Set(readFileSync(join(root, path), 'utf8').match(pattern))].join(
      ', ',
    ),
  ]);
  versions.push([app, pageVersion(await (await ask(app)).text())]);
  versions.push([
    server,
    withSignIn
      ? await liveServerVersion(`${new URL(app).origin}/api/auth`, server)
      : null,
  ]);
  const width = Math.max(...versions.map(([name]) => name.length));
  for (const [name, version] of versions)
    process.stdout.write(
      `${name.padEnd(width)}  ${version ?? (name === server ? 'not read, use --sign-in' : 'no version')}\n`,
    );
  const expected = appNumber();
  const different = versions.filter(
    ([, version]) => version !== null && appVersionNumber(version) !== expected,
  );
  if (different.length > 0) {
    process.stderr.write(
      `These places do not have ${expected}: ${different.map(([name]) => name).join(', ')}\n`,
    );
    process.exitCode = 1;
  }
}
