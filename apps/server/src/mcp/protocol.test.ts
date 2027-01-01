import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { INVALID_REQUEST, ProtocolError } from '@modelcontextprotocol/server';
import Fastify from 'fastify';
import type { OAuthTokenIdentity } from '@tidynotebook/storage-server';
import { loadServerConfig } from '../config.ts';
import { createMcpProtocol, createToolHandler } from './protocol.ts';
import { createMcpTools, retiredTools, type McpTool } from './registry.ts';

const grant: OAuthTokenIdentity = {
  accountId: '00000000-0000-4000-8000-000000000001',
  authUserId: 'test-user',
  standing: 'active',
  grantId: 'test-grant',
  scopes: ['notes:read'],
};

const environment = {
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: 'postgres://test:test@127.0.0.1/test',
  TIDYNOTEBOOK_AUTH_DATABASE_URL: 'postgres://auth:auth@127.0.0.1/test',
  TIDYNOTEBOOK_STORAGE_ROOT: '/tmp',
  TIDYNOTEBOOK_AUTH_SECRET: 'mcp-challenge-test-value-0123456789',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
};

await test('the OpenAI challenge serves exact bytes only on the MCP host', async () => {
  const url = '/.well-known/openai-apps-challenge';
  const token = 'test-OpenAI_challenge';
  for (const setting of [undefined, token]) {
    const app = Fastify();
    const config = loadServerConfig({
      ...environment,
      TIDYNOTEBOOK_MCP_ORIGIN: 'https://mcp.notes.invalid',
      TIDYNOTEBOOK_OPENAI_APPS_CHALLENGE: setting,
    });
    const protocol = createMcpProtocol({
      config,
      app: () => app,
      identity: {
        oauthTokenIdentity: () => assert.fail('The challenge is public.'),
      },
      attempts: {
        count: () => assert.fail('The challenge does not count grant calls.'),
        read: () => assert.fail('The challenge does not read grant counters.'),
        admit: () => assert.fail('The challenge does not admit grant calls.'),
      },
    });
    const route = protocol.routes.find((route) => route.path === url);
    assert.equal(route?.method, 'GET');
    app.get(url, async (request, reply) => {
      const answer = await protocol.handle(request);
      for (const [key, value] of answer.headers) reply.header(key, value);
      return reply
        .code(answer.status)
        .type(answer.mediaType)
        .send(answer.bytes === null ? answer.body : Buffer.from(answer.bytes));
    });
    try {
      const mcp = await app.inject({
        url,
        headers: { host: 'mcp.notes.invalid' },
      });
      const application = await app.inject({
        url,
        headers: { host: '127.0.0.1' },
      });
      assert.equal(application.statusCode, 404);
      assert.equal(mcp.headers['cache-control'], 'no-store');
      assert.equal(mcp.statusCode, setting === undefined ? 404 : 200);
      if (setting !== undefined) {
        assert.equal(mcp.headers['content-type'], 'text/plain');
        assert.equal(mcp.body, token);
      }
    } finally {
      await app.close();
    }
  }
});

await test('Bearer discovery and token refusal have distinct challenges', async () => {
  const app = Fastify();
  const config = loadServerConfig({
    ...environment,
    TIDYNOTEBOOK_MCP_ORIGIN: 'https://mcp.notes.invalid',
  });
  let lookups = 0;
  const protocol = createMcpProtocol({
    config,
    app: () => app,
    identity: {
      oauthTokenIdentity: async () => {
        lookups += 1;
        return null;
      },
    },
    attempts: {
      count: () => assert.fail('A refusal must not count as a grant call.'),
      read: () => assert.fail('A refusal must not read a grant counter.'),
      admit: () => assert.fail('A refusal must not admit an attempt.'),
    },
  });
  app.get('/mcp', async (request, reply) => {
    const answer = await protocol.handle(request);
    for (const [key, value] of answer.headers) reply.header(key, value);
    return reply.code(answer.status).send(answer.body);
  });
  try {
    const discovery = await app.inject('/mcp');
    const invalid = await app.inject({
      url: '/mcp',
      headers: { authorization: 'Bearer test-invalid-token' },
    });
    const header =
      'Bearer resource_metadata="https://mcp.notes.invalid/.well-known/oauth-protected-resource/mcp", scope="notes:read notes:write tasks:read tasks:write"';
    assert.equal(discovery.headers['www-authenticate'], header);
    assert.equal(
      invalid.headers['www-authenticate'],
      `${header}, error="invalid_token"`,
    );
    for (const answer of [discovery, invalid]) {
      assert.equal(answer.statusCode, 401);
      assert.deepEqual(answer.json(), { error: 'invalid_token' });
    }
    assert.equal(lookups, 1);
  } finally {
    await app.close();
  }
});

await test('both MCP protocols advertise the version of the app and icons from the configured HTTPS origin', async (t) => {
  for (const origin of [
    'https://mcp.notes.invalid:8443',
    'http://mcp.notes.invalid',
  ])
    await t.test(origin, async () => {
      const app = Fastify();
      const config = loadServerConfig({
        ...environment,
        TIDYNOTEBOOK_MCP_ORIGIN: origin,
        TIDYNOTEBOOK_BUILD_COMMIT: 'f42ca30f'.repeat(5),
        TIDYNOTEBOOK_BUILD_VERSION: '0.39.0+f42ca30f',
      });
      const protocol = createMcpProtocol({
        config,
        app: () => app,
        identity: { oauthTokenIdentity: async () => grant },
        attempts: {
          count: () => ({ current: 1, ttl: 1_000 }),
          read: () => assert.fail('Discovery does not read a grant counter.'),
          admit: () => assert.fail('Discovery does not admit an attempt.'),
        },
        tools: [],
      });
      app.removeContentTypeParser('application/json');
      app.addContentTypeParser(
        'application/json',
        { parseAs: 'buffer' },
        (_request, body, done) => done(null, body),
      );
      app.post('/mcp', async (request, reply) => {
        const response = await protocol.handle(request);
        return reply.code(response.status).send(response.body);
      });
      const httpsInfo = {
        name: 'tidy notebook',
        title: 'Tidy Notebook',
        version: '0.39.0+f42ca30f',
        icons: [
          {
            src: `${origin}/apple-touch-icon.png`,
            mimeType: 'image/png',
            sizes: ['180x180'],
          },
          {
            src: `${origin}/favicon.svg`,
            mimeType: 'image/svg+xml',
            sizes: ['any'],
          },
        ],
      };
      const { icons: _icons, ...httpInfo } = httpsInfo;
      const expected = origin.startsWith('https:') ? httpsInfo : httpInfo;
      const clientInfo = { name: 'test', version: '1' };
      try {
        for (const request of [
          {
            method: 'initialize',
            headers: {},
            params: {
              protocolVersion: '2025-11-25',
              capabilities: {},
              clientInfo,
            },
            info: (result: object): unknown =>
              Reflect.get(result, 'serverInfo'),
          },
          {
            method: 'server/discover',
            headers: {
              'mcp-protocol-version': '2026-07-28',
              'mcp-method': 'server/discover',
            },
            params: {
              _meta: {
                'io.modelcontextprotocol/protocolVersion': '2026-07-28',
                'io.modelcontextprotocol/clientInfo': clientInfo,
                'io.modelcontextprotocol/clientCapabilities': {},
              },
            },
            info: (result: object): unknown => {
              const meta: unknown = Reflect.get(result, '_meta');
              assert.ok(meta !== null && typeof meta === 'object');
              return Reflect.get(meta, 'io.modelcontextprotocol/serverInfo');
            },
          },
        ]) {
          const response = await app.inject({
            method: 'POST',
            url: '/mcp',
            headers: {
              ...request.headers,
              host: 'other.notes.invalid',
              authorization: 'Bearer test-token',
              accept: 'application/json, text/event-stream',
            },
            payload: {
              jsonrpc: '2.0',
              id: 1,
              method: request.method,
              params: request.params,
            },
          });
          assert.equal(response.statusCode, 200, response.body);
          const body: unknown = response.json();
          assert.ok(
            body !== null && typeof body === 'object' && 'result' in body,
          );
          const result = body.result;
          assert.ok(result !== null && typeof result === 'object');
          assert.deepEqual(request.info(result), expected);
        }
      } finally {
        await app.close();
      }
    });
});

await test('the exact registered handler refuses a write before tool or contract execution', async () => {
  let executions = 0;
  let contractCalls = 0;
  const tool: McpTool = {
    definition: { name: 'test_write', inputSchema: { type: 'object' } },
    scope: 'notes:write',
    operations: ['listWorkspaces'],
    run: async (_input, context) => {
      executions += 1;
      await context.call('listWorkspaces');
      return { content: [] };
    },
  };
  const handler = createToolHandler(grant, [tool], () => {
    contractCalls += 1;
    return Promise.resolve({ status: 200, body: {} });
  });
  await assert.rejects(
    handler({
      method: 'tools/call',
      params: { name: 'test_write', arguments: {} },
    }),
    (error: unknown) =>
      error instanceof ProtocolError && error.code === INVALID_REQUEST,
  );
  assert.equal(executions, 0);
  assert.equal(contractCalls, 0);
});

await test('a challenge for more access keeps the access of the grant', async () => {
  const app = Fastify();
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body),
  );
  const config = loadServerConfig({
    ...environment,
    TIDYNOTEBOOK_MCP_ORIGIN: 'https://mcp.notes.invalid',
  });
  const state = { current: 1, ttl: 1 };
  const protocol = createMcpProtocol({
    config,
    app: () => app,
    identity: {
      oauthTokenIdentity: () =>
        Promise.resolve({ ...grant, scopes: ['notes:read', 'notes:write'] }),
    },
    attempts: {
      count: () => state,
      read: () => state,
      admit: () => ({ admitted: true, ttl: 1 }),
    },
  });
  app.post('/mcp', async (request, reply) => {
    const answer = await protocol.handle(request);
    for (const [key, value] of answer.headers) reply.header(key, value);
    return reply.code(answer.status).send(answer.body);
  });
  try {
    const refused = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: 'Bearer test-token' },
      payload: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'create_task', arguments: {} },
      },
    });
    assert.equal(refused.statusCode, 403);
    assert.match(
      String(refused.headers['www-authenticate']),
      /scope="notes:read notes:write tasks:read tasks:write", error="insufficient_scope"/,
    );
  } finally {
    await app.close();
  }
});

await test('a call to a retired tool gets the reason and starts no contract call', async () => {
  const names: unknown = JSON.parse(
    await readFile(
      new URL(
        '../../../../tools/checks/retired-mcp-tools.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.deepEqual(names, [...retiredTools.keys()]);
  const heard: string[] = [];
  const handler = createToolHandler(
    grant,
    createMcpTools(),
    () => assert.fail('A retired tool must start no contract call.'),
    (_accountId, name, outcome) => heard.push(`${name} ${outcome}`),
  );
  const answer = await handler({
    method: 'tools/call',
    params: {
      name: 'publish_note',
      arguments: { fileId: 'x', password: 'synthetic example' },
    },
  });
  assert.equal(answer.isError, true);
  assert.match(JSON.stringify(answer.content), /select Publish/);
  assert.doesNotMatch(JSON.stringify(answer), /synthetic example/);
  assert.deepEqual(heard, ['publish_note refused']);
});

await test('the tool listener hears the privacy choice of the MCP request', async () => {
  const heard: [string, string, boolean][] = [];
  const tool: McpTool = {
    definition: { name: 'test_read', inputSchema: { type: 'object' } },
    scope: 'notes:read',
    operations: ['listWorkspaces'],
    run: () => Promise.resolve({ content: [] }),
  };
  for (const doNotTrack of [true, false]) {
    const handler = createToolHandler(
      { ...grant, scopes: ['notes:read'] },
      [tool],
      () => Promise.resolve({ status: 200, body: {} }),
      (_accountId, name, outcome, choice) => {
        heard.push([name, outcome, choice]);
      },
      doNotTrack,
    );
    await handler({
      method: 'tools/call',
      params: { name: 'test_read', arguments: {} },
    });
  }
  assert.deepEqual(heard, [
    ['test_read', 'ok', true],
    ['test_read', 'ok', false],
  ]);
});

await test('all registered note and task handlers send no notification before or with their result', async (t) => {
  const { InMemoryTransport } = await import('@modelcontextprotocol/server');
  const { createMcpServer } = await import('./protocol.ts');
  const mcpTools = createMcpTools();
  const { randomUUID } = await import('node:crypto');
  const workspaceId = randomUUID();
  const fileId = randomUUID();
  const version = randomUUID();
  const { createDocumentService } =
    await import('@tidynotebook/storage-server');
  const documents = createDocumentService();
  const bytes = documents.start('Text');
  for (const tool of mcpTools)
    await t.test(tool.definition.name, async () => {
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const done = Promise.withResolvers<void>();
      const messages: unknown[] = [];
      let calls = 0;
      const server = createMcpServer(
        {
          ...grant,
          scopes: ['notes:read', 'notes:write', 'tasks:read', 'tasks:write'],
        },
        [
          {
            ...tool,
            run: (input, context) => {
              assert.deepEqual(Object.keys(context), [
                'call',
                'grantId',
                'clientLeft',
              ]);
              assert.equal(Object.isFrozen(context), true);
              return tool.run(input, context);
            },
          },
        ],
        async (id) => {
          calls += 1;
          entered.resolve();
          await release.promise;
          if (id === 'countTasks') return { status: 200, body: { count: 3 } };
          if (id === 'listPublishedLinks')
            return { status: 200, body: { links: [] } };
          if (id === 'revokePublishedLink')
            return { status: 200, body: { removed: true } };
          if (id === 'listWorkspaceChanges')
            return {
              status: 200,
              body: {
                workspaceId,
                area: 'all',
                changes: [],
                nextCursor: 'cursor',
                hasMore: false,
              },
            };
          if (
            id === 'createTask' ||
            id === 'updateTask' ||
            id === 'completeTask' ||
            id === 'trashTask'
          )
            return {
              status: 200,
              body: {
                kind: id === 'completeTask' ? 'completed' : 'applied',
                task: {
                  workspaceId,
                  id: fileId,
                  occurrenceId: version,
                  state: id === 'completeTask' ? 'completed' : 'open',
                  revision: 2,
                  trashedAt: id === 'trashTask' ? '2026-12-04T00:00:00Z' : null,
                },
              },
            };
          return {
            status: id === 'createFile' ? 201 : 200,
            body: {
              status: 'other_request',
              workspaces: [],
              files: [],
              hits: [],
              backlinks: [],
              revisions: [],
              tags: [],
              notesToRead: 0,
              nextCursor: null,
              fileId,
              path: 'Note.md',
              kind: 'note',
              revision: {
                fileId,
                path: 'Note.md',
                revisionId: randomUUID(),
                deleted: id === 'deleteFile',
              },
              head: {
                fileId,
                path: 'Note.md',
                revisionId: version,
                kind: 'note',
                deleted: false,
                text: 'Text',
                epoch: 1,
                document: Buffer.from(bytes).toString('base64'),
              },
            },
          };
        },
        { origin: 'http://localhost', version: 'development' },
      );
      const [client, transport] = InMemoryTransport.createLinkedPair();
      client.onmessage = (message) => {
        messages.push(message);
        if ('id' in message && message.id === 2) done.resolve();
      };
      try {
        await server.connect(transport);
        await client.start();
        const initialized = Promise.withResolvers<unknown>();
        const receive = client.onmessage;
        client.onmessage = (message) => {
          if ('id' in message && message.id === 1) initialized.resolve(message);
          else receive(message);
        };
        await client.send({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-11-25',
            capabilities: {},
            clientInfo: { name: 'unit', version: '1' },
          },
        });
        const reply = await initialized.promise;
        assert.partialDeepStrictEqual(reply, {
          result: {
            serverInfo: { name: 'tidy notebook', title: 'Tidy Notebook' },
          },
        });
        await client.send({
          jsonrpc: '2.0',
          method: 'notifications/initialized',
        });
        const task = { workspaceId, taskId: fileId, seenRevision: 1 };
        const note = { workspaceId, fileId, version };
        const inputs: Record<string, Record<string, unknown>> = {
          list_tasks: { workspaceId, mode: 'count' },
          create_task: { workspaceId, title: 'Desk' },
          update_task: {
            ...task,
            command: { kind: 'edit', fields: { title: 'Desk' } },
          },
          complete_task: { ...task, occurrenceId: version },
          delete_task: task,
          list_workspaces: {},
          list_published_links: { workspaceId },
          revoke_published_link: { workspaceId, publicationId: fileId },
          list_notes: { workspaceId },
          list_tags: { workspaceId },
          read_notes: { items: [{ workspaceId, fileId }] },
          list_changes: { workspaceId },
          search_notes: { query: 'find' },
          create_note: { workspaceId, path: 'New.md', text: 'New' },
          edit_note: { ...note, text: 'New' },
          append_to_note: { ...note, text: 'New' },
          patch_note: {
            ...note,
            changes: [{ operation: 'insert_at_end', text: 'New' }],
          },
          move_note: { ...note, path: 'Moved.md' },
          move_note_to_trash: note,
          delete_note: note,
        };
        await client.send({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: tool.definition.name,
            arguments: inputs[tool.definition.name] ?? { workspaceId, fileId },
            _meta: {
              progressToken: 'progress-test',
              'io.modelcontextprotocol/logLevel': 'debug',
            },
          },
        });
        await Promise.race([
          entered.promise,
          done.promise.then(() => {
            throw new Error('The real tool did not start a contract call.');
          }),
        ]);
        assert.equal(
          messages.length,
          0,
          'A held contract call must send no progress or logging notification.',
        );
        release.resolve();
        await done.promise;
        assert.ok(calls > 0);
        assert.equal(messages.length, 1);
        const message = messages[0];
        assert.ok(
          message && typeof message === 'object' && 'result' in message,
        );
        assert.ok(message.result && typeof message.result === 'object');
        assert.equal(Reflect.get(message.result, 'isError'), undefined);
        assert.equal(
          'method' in message,
          false,
          'Only the result can leave the registered handler.',
        );
      } finally {
        release.resolve();
        await server.close();
        await client.close();
      }
    });
});

await test('a tool call sends a write again when the storage was not available', async () => {
  const app = Fastify();
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (_request, content, done) => done(null, content),
  );
  const config = loadServerConfig({
    ...environment,
    TIDYNOTEBOOK_MCP_ORIGIN: 'https://mcp.notes.invalid',
  });
  const body = { mutationId: '00000000-0000-4000-8000-000000000002' };
  const saves: unknown[] = [];
  const state = { current: 1, ttl: 1 };
  const protocol = createMcpProtocol({
    config,
    app: () => app,
    identity: {
      oauthTokenIdentity: () =>
        Promise.resolve({ ...grant, scopes: ['notes:read', 'notes:write'] }),
    },
    attempts: {
      count: () => Promise.resolve(state),
      read: () => Promise.resolve(state),
      admit: () => Promise.resolve({ ...state, admitted: true }),
    },
    tools: [
      {
        definition: { name: 'test_write', inputSchema: { type: 'object' } },
        scope: 'notes:write',
        operations: ['createFile'],
        run: async (_input, { call }) => {
          const { status } = await call('createFile', {
            params: { workspaceId: 'one' },
            body,
          });
          return { content: [{ type: 'text', text: String(status) }] };
        },
      },
    ],
  });
  app.post('/api/workspaces/one/files', (request, reply) => {
    saves.push(JSON.parse(String(request.body)));
    return saves.length === 1
      ? reply.code(503).send({ code: 'storage_unavailable' })
      : reply.code(201).send({});
  });
  app.post('/mcp', async (request, reply) => {
    const answer = await protocol.handle(request);
    return reply.code(answer.status).send(answer.body);
  });
  try {
    const answer = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: {
        authorization: 'Bearer test-token',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-11-25',
      },
      payload: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'test_write', arguments: {} },
      },
    });
    assert.match(answer.body, /"text":"201"/);
    assert.deepEqual(saves, [body, body]);
  } finally {
    await app.close();
  }
});
