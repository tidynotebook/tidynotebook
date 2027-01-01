/** The maintained MCP transport, confined to this directory. */
import { Buffer } from 'node:buffer';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  findOperation,
  isInvitationOrMembershipPath,
} from '@tidynotebook/api-contract';
import {
  oauthAreaScopes,
  oauthScopeAllowed,
  productName,
  type OAuthAreaScope,
} from '@tidynotebook/core';
import type {
  IdentityStoreHandle,
  OAuthTokenIdentity,
} from '@tidynotebook/storage-server';
import {
  createMcpHandler,
  deserializeMessage,
  isJSONRPCRequest,
  isLegacyRequest,
  INVALID_REQUEST,
  METHOD_NOT_FOUND,
  ProtocolError,
  Server,
  WebStandardStreamableHTTPServerTransport,
  type CallToolRequest,
  type CallToolResult,
} from '@modelcontextprotocol/server';
import { bearerToken, withToolDelegation } from '../auth/actor.ts';
import { secretDigest } from '../auth/publication-secrets.ts';
import { asksNotToTrack } from '../analytics/privacy.ts';
import type { ServerConfig } from '../config.ts';
import type { AttemptCounter } from '../plugins/attempt-store.ts';
import { hostName } from '../plugins/host.ts';
import type { ProtocolAdapter, ProtocolResult } from '../plugins/register.ts';
import { applicationOrigins } from '../served-origins.ts';
import {
  checkToolRegistry,
  createMcpTools,
  retiredTools,
  runTool,
  type ContractCall,
  type McpTool,
} from './registry.ts';
import { withWriteRetries } from './retry.ts';

const metadataPaths = [
  '/.well-known/oauth-protected-resource/mcp',
  '/.well-known/oauth-protected-resource',
] as const;
const openaiChallengePath = '/.well-known/openai-apps-challenge';
export const mcpRoutes = [
  { method: 'POST', path: '/mcp', protocolErrors: true },
  { method: 'GET', path: '/mcp', protocolErrors: true },
  ...metadataPaths.map((path) => ({ method: 'GET' as const, path })),
  { method: 'GET', path: openaiChallengePath },
] as const;

function answer(
  status: number,
  body: unknown,
  headers: readonly (readonly [string, string])[] = [],
): ProtocolResult {
  return {
    status,
    mediaType: 'application/json',
    body,
    headers: [['cache-control', 'no-store'], ...headers],
    cookies: [],
    bytes: null,
  };
}

/** A pre-protocol refusal never repeats a request or an engine notice. */
export function mcpProtocolError(status: number): ProtocolResult {
  return answer(status, {
    jsonrpc: '2.0',
    id: null,
    error: {
      code: status >= 500 ? -32603 : status === 429 ? -32000 : INVALID_REQUEST,
      message:
        status === 429
          ? 'Too many requests. Try again later.'
          : status >= 500
            ? 'The server cannot complete the request. Try again later.'
            : 'The request is not valid. Check the request and try again.',
    },
  });
}

/**
 * The access that a client asks for to call one more tool. A new approval
 * replaces the access of the grant, so the challenge also names the access
 * that the grant has now, and the read access that each write needs.
 */
function stepUpScopes(
  granted: readonly string[],
  needed: OAuthAreaScope,
): readonly OAuthAreaScope[] {
  const read = needed.replace(':write', ':read');
  return oauthAreaScopes.filter(
    (scope) => scope === needed || scope === read || granted.includes(scope),
  );
}

function challenge(
  resource: string,
  refusal: 'discovery' | 'invalid_token' | readonly OAuthAreaScope[],
): ProtocolResult {
  const missing = refusal !== 'discovery' && refusal !== 'invalid_token';
  const error = missing ? 'insufficient_scope' : 'invalid_token';
  return answer(missing ? 403 : 401, { error }, [
    [
      'www-authenticate',
      `Bearer resource_metadata="${new URL('/.well-known/oauth-protected-resource/mcp', resource).href}", scope="${(missing ? refusal : oauthAreaScopes).join(' ')}"${refusal === 'discovery' ? '' : `, error="${error}"`}`,
    ],
  ]);
}

/** Reject arrays before the legacy SDK can dispatch a batch past one call's scope check. */
function isBatchRequest(body: unknown): boolean {
  return (
    Buffer.isBuffer(body) && body.toString('utf8').trimStart().startsWith('[')
  );
}

export type McpDependencies = {
  readonly config: ServerConfig;
  readonly identity: Pick<IdentityStoreHandle, 'oauthTokenIdentity'>;
  readonly attempts: AttemptCounter;
  readonly app: () => FastifyInstance;
  /** Test composition only. */
  readonly tools?: readonly McpTool[];
  /** Hears each tool call by name and outcome, for product analytics. */
  readonly onToolCalled?: ToolCallListener;
};

export type ToolCallOutcome = 'ok' | 'refused' | 'failed';

export type ToolCallListener = (
  accountId: string,
  tool: string,
  outcome: ToolCallOutcome,
  /** Whether the MCP request asked not to be tracked. */
  doNotTrack: boolean,
) => void;

const methods: Readonly<
  Record<
    string,
    'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD' | 'OPTIONS'
  >
> = {
  get: 'GET',
  post: 'POST',
  put: 'PUT',
  delete: 'DELETE',
  patch: 'PATCH',
  head: 'HEAD',
  options: 'OPTIONS',
};

/** Internal dispatch reads every address and method from the generated contract. */
function contractCall(
  app: () => FastifyInstance,
  origin: string,
  doNotTrack: boolean,
): ContractCall {
  return async (id, input = {}) => {
    const operation = findOperation(id);
    if (operation === undefined)
      throw new Error('The contract operation is missing.');
    if (isInvitationOrMembershipPath(operation.path))
      return { status: 401, body: undefined };
    const method = methods[operation.method];
    if (method === undefined)
      throw new Error('The contract method is missing.');
    const path = operation.path.replaceAll(
      /\{([^{}]+)\}/g,
      (_match, name: string) => {
        const value = input.params?.[name];
        if (value === undefined)
          throw new Error('The contract parameter is missing.');
        return encodeURIComponent(value);
      },
    );
    const query = new URLSearchParams(
      Object.entries(input.query ?? {}).map(([name, value]) => [
        name,
        String(value),
      ]),
    );
    const result = await app().inject({
      method,
      url: `${path}${query.size === 0 ? '' : `?${query.toString()}`}`,
      headers: {
        host: new URL(origin).host,
        // The internal request carries the privacy choice of the MCP request,
        // so the operation it runs records no analytics event either.
        ...(doNotTrack ? { 'sec-gpc': '1' } : {}),
        ...(input.expectedVersion === undefined
          ? {}
          : { 'if-match': `"${input.expectedVersion}"` }),
        ...(input.body === undefined
          ? {}
          : { 'content-type': 'application/json' }),
      },
      ...(input.body === undefined
        ? {}
        : { payload: JSON.stringify(input.body) }),
    });
    const body: unknown = result.body === '' ? undefined : result.json();
    return { status: result.statusCode, body };
  };
}

const hasLeft = (request: FastifyRequest) => (): boolean =>
  request.raw.socket.destroyed;

export function createMcpProtocol(
  dependencies: McpDependencies,
): ProtocolAdapter {
  const { config, identity, attempts } = dependencies;
  const tools = dependencies.tools ?? createMcpTools();
  checkToolRegistry(tools);
  const callFor = (request: FastifyRequest): ContractCall =>
    withWriteRetries(
      contractCall(
        dependencies.app,
        config.origin,
        asksNotToTrack(request.headers),
      ),
      hasLeft(request),
    );
  return {
    protocol: 'mcp',
    routes: mcpRoutes,
    enabled: () => config.mcpOrigin !== null,
    error: mcpProtocolError,
    handle: async (request) => {
      const origin = config.mcpOrigin;
      if (origin === null) return mcpProtocolError(404);
      const path = request.url.split('?')[0];
      if (path === openaiChallengePath) {
        const token = config.openaiAppsChallenge;
        if (
          token === null ||
          hostName(request.headers.host) !== new URL(origin).hostname
        )
          return mcpProtocolError(404);
        return {
          ...answer(200, undefined),
          mediaType: 'text/plain',
          bytes: Buffer.from(token),
        };
      }
      const resource = `${origin}/mcp`;
      if (metadataPaths.some((metadataPath) => metadataPath === path))
        return answer(200, {
          resource,
          authorization_servers: [`${config.origin}/api/auth`],
          scopes_supported: oauthAreaScopes,
          bearer_methods_supported: ['header'],
        });
      if (
        request.headers.origin !== undefined &&
        (typeof request.headers.origin !== 'string' ||
          ![origin, ...applicationOrigins(config.servedOrigins)].includes(
            request.headers.origin,
          ))
      )
        return mcpProtocolError(403);
      const token = bearerToken(request.headers.authorization);
      const grant =
        token === null
          ? null
          : await identity.oauthTokenIdentity(
              secretDigest.digest(token),
              resource,
            );
      if (grant === null || !oauthScopeAllowed(grant.scopes.join(' ')))
        return challenge(
          resource,
          token === null ? 'discovery' : 'invalid_token',
        );
      const counted = await Promise.all([
        attempts.count(
          `mcp-grant:${secretDigest.digest(grant.grantId)}`,
          config.rateLimit.windowSeconds * 1000,
          Date.now(),
        ),
        attempts.count(
          `mcp-account:${grant.accountId}`,
          config.rateLimit.windowSeconds * 1000,
          Date.now(),
        ),
      ]);
      if (counted.some((state) => state.current > config.rateLimit.max))
        return mcpProtocolError(429);
      if (isBatchRequest(request.body)) return mcpProtocolError(400);
      // The library parses the message. This read only selects a scope challenge.
      const message = protocolMessage(request);
      if (
        message !== null &&
        isJSONRPCRequest(message) &&
        message.method === 'tools/call'
      ) {
        const name = message.params?.name;
        const tool = tools.find((entry) => entry.definition.name === name);
        if (tool && !permitsTool(grant, tool))
          return challenge(resource, stepUpScopes(grant.scopes, tool.scope));
      }
      return serve(
        request,
        { origin, version: config.appVersion },
        grant,
        tools,
        callFor(request),
        config.limits.bodyBytes,
        dependencies.onToolCalled,
      );
    },
  };
}

function protocolMessage(request: FastifyRequest) {
  try {
    return Buffer.isBuffer(request.body)
      ? deserializeMessage(request.body.toString('utf8'))
      : null;
  } catch {
    return null;
  }
}

function permitsTool(grant: OAuthTokenIdentity, tool: McpTool): boolean {
  return (
    grant.scopes.includes(tool.scope) ||
    (tool.alternativeReadScope !== undefined &&
      grant.scopes.includes(tool.alternativeReadScope))
  );
}

/** Both protocol eras register this exact handler. */
export function createToolHandler(
  grant: OAuthTokenIdentity,
  tools: readonly McpTool[],
  call: ContractCall,
  onToolCalled?: ToolCallListener,
  doNotTrack = false,
  clientLeft?: () => boolean,
): (message: CallToolRequest) => Promise<CallToolResult> {
  return async (message) => {
    const report = (outcome: ToolCallOutcome): void =>
      onToolCalled?.(grant.accountId, message.params.name, outcome, doNotTrack);
    const tool = tools.find(
      (entry) => entry.definition.name === message.params.name,
    );
    if (tool === undefined) {
      report('refused');
      const retired = retiredTools.get(message.params.name);
      if (retired !== undefined)
        return { content: [{ type: 'text', text: retired }], isError: true };
      throw new ProtocolError(
        METHOD_NOT_FOUND,
        'This tool is not available. Read the tool list and try again.',
      );
    }
    if (!permitsTool(grant, tool)) {
      report('refused');
      throw new ProtocolError(
        INVALID_REQUEST,
        'This grant cannot call this tool. Ask for the required access and try again.',
      );
    }
    try {
      const result = await withToolDelegation(grant, tool.operations, () =>
        runTool(
          tool,
          message.params.arguments ?? {},
          call,
          grant.grantId,
          clientLeft,
        ),
      );
      report(result.isError === true ? 'failed' : 'ok');
      return result;
    } catch (error) {
      report('failed');
      throw error;
    }
  };
}

/** What a signed-in client reads about the server. */
type ServerBuild = { readonly origin: string; readonly version: string };

/** Both protocol eras use this factory and only these tool handlers. */
export function createMcpServer(
  grant: OAuthTokenIdentity,
  tools: readonly McpTool[],
  call: ContractCall,
  { origin, version }: ServerBuild,
  onToolCalled?: ToolCallListener,
  doNotTrack = false,
  clientLeft?: () => boolean,
): Server {
  const server = new Server(
    {
      name: 'tidy notebook',
      title: productName,
      version,
      ...(origin.startsWith('https://')
        ? {
            icons: [
              {
                src: new URL('/apple-touch-icon.png', origin).href,
                mimeType: 'image/png',
                sizes: ['180x180'],
              },
              {
                src: new URL('/favicon.svg', origin).href,
                mimeType: 'image/svg+xml',
                sizes: ['any'],
              },
            ],
          }
        : {}),
    },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler('tools/list', () => ({
    tools: tools.map((tool) => tool.definition),
  }));
  server.setRequestHandler(
    'tools/call',
    createToolHandler(grant, tools, call, onToolCalled, doNotTrack, clientLeft),
  );
  return server;
}

async function serve(
  request: FastifyRequest,
  build: ServerBuild,
  grant: OAuthTokenIdentity,
  tools: readonly McpTool[],
  call: ContractCall,
  bodyBytes: number,
  onToolCalled?: ToolCallListener,
): Promise<ProtocolResult> {
  const doNotTrack = asksNotToTrack(request.headers);
  const factory = () =>
    createMcpServer(
      grant,
      tools,
      call,
      build,
      onToolCalled,
      doNotTrack,
      hasLeft(request),
    );
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers))
    if (typeof value === 'string') headers.set(name, value);
  headers.delete('authorization');
  headers.delete('cookie');
  headers.delete('content-length');
  const web = new Request(new URL(request.url, build.origin), {
    method: request.method,
    headers,
    ...(Buffer.isBuffer(request.body) && request.method === 'POST'
      ? { body: new Uint8Array(request.body) }
      : {}),
  });
  const modern = createMcpHandler(factory, {
    legacy: 'reject',
    maxSubscriptions: 0,
    maxRequestBodySize: bodyBytes,
  });
  let close = modern.close;
  try {
    let response: Response;
    if (
      request.method === 'POST' &&
      (await isLegacyRequest(web, undefined, { maxRequestBodySize: bodyBytes }))
    ) {
      const server = factory();
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
        maxRequestBodySize: bodyBytes,
      });
      close = async () => {
        await transport.close();
        await server.close();
        await modern.close();
      };
      await server.connect(transport);
      response = await transport.handleRequest(web);
    } else response = await modern.fetch(web);
    if (response.status === 202)
      return {
        status: 202,
        mediaType: '',
        body: undefined,
        headers: [['cache-control', 'no-store']],
        cookies: [],
        bytes: null,
      };
    if (
      !(response.headers.get('content-type') ?? '').startsWith(
        'application/json',
      )
    )
      throw new Error('The MCP transport must answer JSON.');
    const allow = response.headers.get('allow');
    return answer(
      response.status,
      await response.json(),
      allow === null ? [] : [['allow', allow]],
    );
  } finally {
    await close();
  }
}
