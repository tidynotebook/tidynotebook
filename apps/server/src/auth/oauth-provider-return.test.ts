import assert from 'node:assert/strict';
import test from 'node:test';
import { oauthProviderReturn } from './oauth-provider-return.ts';

await test('a Google sign-in for a connected app returns only to the page of its request', () => {
  const query = 'client_id=a&state=b+c%23&scope=notes%3Aread&sig=d%2Be%3D';
  const page = `/oauth/sign-in?${query}`;
  assert.deepEqual(
    oauthProviderReturn('/sign-in/social', {
      oauth_query: query,
      callbackURL: 'https://evil.example/',
      errorCallbackURL: '//evil.example',
    }),
    { callbackURL: page, newUserCallbackURL: page, errorCallbackURL: page },
  );
  const hostile = oauthProviderReturn('/sign-in/social', {
    oauth_query: '/../..//evil.example#\\\n',
  });
  assert.ok(hostile);
  assert.equal(
    new URL(hostile.errorCallbackURL, 'https://notes.example').pathname,
    '/oauth/sign-in',
  );
  assert.equal(new URL(hostile.errorCallbackURL, 'https://a.example').hash, '');
  assert.equal(
    oauthProviderReturn('/sign-in/email', { oauth_query: query }),
    null,
  );
  for (const body of [null, {}, { oauth_query: '' }, { oauth_query: 1 }])
    assert.equal(oauthProviderReturn('/sign-in/social', body), null);
});
