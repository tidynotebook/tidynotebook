import assert from 'node:assert/strict';
import test from 'node:test';
import fastify from 'fastify';
import { keepNoAnswers } from './stored-answers.ts';

function appWith(headers: Readonly<Record<string, string>>) {
  const app = fastify();
  keepNoAnswers(app);
  app.get('/*', async (_request, reply) => reply.headers(headers).send({}));
  return async (url: string) => (await app.inject(url)).headers;
}

await test('the browser keeps no answer of the API that states no rule', async () => {
  const read = appWith({});
  for (const url of ['/api/account', '/api/workspaces?limit=500'])
    assert.equal((await read(url))['cache-control'], 'no-store');
});

await test('a refusal and a failure of the API have the rule too', async () => {
  const app = fastify();
  keepNoAnswers(app);
  app.get('/api/broken', () => Promise.reject(new Error('broken')));
  for (const url of ['/api/broken', '/api/missing'])
    assert.equal(
      (await app.inject(url)).headers['cache-control'],
      'no-store',
      url,
    );
});

await test('a route keeps its own rule', async () => {
  const read = appWith({ 'cache-control': 'private, max-age=60' });
  assert.equal(
    (await read('/api/account/plan'))['cache-control'],
    'private, max-age=60',
  );
});

await test('an answer with an entity tag stays as its route made it', async () => {
  const read = appWith({ etag: '"one"' });
  const headers = await read('/api/workspaces/a/attachments/b');
  assert.equal(headers['cache-control'], undefined);
  assert.equal(headers.etag, '"one"');
});

await test('an answer that is not of the API gets no rule', async () => {
  const read = appWith({});
  for (const url of [
    '/api/auth/oauth2/token',
    '/.well-known/oauth-protected-resource',
    '/published/token/attachments/file/revision',
    '/assets/app.js',
    '/mcp',
    '/health',
    '/',
  ])
    assert.equal((await read(url))['cache-control'], undefined, url);
});
