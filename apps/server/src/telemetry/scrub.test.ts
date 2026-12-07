import assert from 'node:assert/strict';
import test from 'node:test';
import {
  removedMessage,
  scrubAttributes,
  scrubBreadcrumb,
  scrubEvent,
  scrubQueryText,
} from './scrub.ts';

await test('an error event keeps the type and loses content', () => {
  const event = scrubEvent({
    message: 'note body: my diary',
    request: {
      url: '/api/workspaces/w1/search?q=diary',
      method: 'GET',
      cookies: { session: 'secret' },
      headers: { authorization: 'Bearer tok' },
      data: '{"text":"my diary"}',
      query_string: 'q=diary',
    },
    user: { id: 'account-1', email: 'a@example.com', ip_address: '1.2.3.4' },
    exception: {
      values: [{ type: 'TypeError', value: 'cannot read "my diary"' }],
    },
    breadcrumbs: [
      { category: 'console', message: 'person@example.com' },
      { category: 'http', data: { url: '/published/token-1?ticket=t' } },
    ],
    extra: { note: 'my diary' },
    server_name: 'host-1',
  });
  assert.deepEqual(event, {
    message: removedMessage,
    request: { url: '/api/workspaces/w1/search?[redacted]', method: 'GET' },
    user: { id: 'account-1' },
    exception: { values: [{ type: 'TypeError', value: removedMessage }] },
    breadcrumbs: [
      { category: 'http', data: { url: '/published/[redacted]?[redacted]' } },
    ],
  });
});

await test('span attributes lose addresses, headers and literals', () => {
  assert.deepEqual(
    scrubAttributes({
      'url.full': 'https://app.example/api/x?q=private',
      'client.address': '1.2.3.4',
      'http.request.header.cookie': 'a=b',
      'http.request.header.x_custom': 'value',
      'db.query.text': "select * from notes where body = 'diary'",
      'db.operation.name': 'select',
      'account.id': 'account-1',
      note: { value: 'mail me at a@example.com', type: 'string' },
    }),
    {
      'url.full': 'https://app.example/api/x?[redacted]',
      'db.query.text': `select ${removedMessage}`,
      'db.operation.name': 'select',
      'account.id': 'account-1',
      note: { value: 'mail me at [redacted]', type: 'string' },
    },
  );
});

await test('a parameterized statement keeps its text', () => {
  const text = 'select id from notes where workspace_id = $1 and id = $2';
  assert.equal(scrubQueryText(text), text);
  assert.equal(
    scrubQueryText("update x set y = 'z'"),
    `update ${removedMessage}`,
  );
});

await test('a console breadcrumb is dropped', () => {
  assert.equal(scrubBreadcrumb({ category: 'console', message: 'x' }), null);
});
