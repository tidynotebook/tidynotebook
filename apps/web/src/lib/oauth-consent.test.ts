import assert from 'node:assert/strict';
import test from 'node:test';
import { oauthSignInQuery, oauthInvalidMessage } from './oauth-entry.ts';
import { oauthSignInRoute } from './oauth-routes.ts';
import {
  footerSignInAddress,
  oauthAcceptedScope,
  initialOAuthAccess,
  oauthConsentFacts,
  oauthFailureMessage,
  oauthPageStep,
  oauthRequest,
} from './oauth-consent.ts';

function search(changes: Record<string, string> = {}): string {
  const values = {
    client_id: 'https://metadata.example/client.json',
    redirect_uri: 'https://answers.example/callback',
    scope: 'notes:read notes:write offline_access',
    sig: 'signed-by-server',
    exp: '1234567890',
    ...changes,
  };
  return `?${Object.entries(values)
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    )
    .join('&')}`;
}

await test('the claimed brand is text and the CIMD host is the identity', () => {
  const request = oauthRequest(search());
  assert.ok(request);
  const facts = oauthConsentFacts(request, {
    client_id: request.clientId,
    client_name: '<img src=x onerror=alert(1)> ChatGPT',
    client_uri: 'https://openai.com',
    logo_uri: 'https://openai.com/logo.png',
  });
  assert.ok(facts);
  assert.equal(facts.claimedName, '<img src=x onerror=alert(1)> ChatGPT');
  assert.equal(facts.clientHost, 'metadata.example');
  assert.equal(facts.redirectHost, 'answers.example');
  assert.equal(facts.localWarning, null);
  assert.deepEqual(facts.requested, { notes: 'write', tasks: 'none' });
  assert.equal(oauthConsentFacts(request, { client_id: 'other' }), null);
});

await test('DCR is not verified and never uses a claimed brand host as identity', () => {
  const request = oauthRequest(search({ client_id: 'unowned-client' }));
  assert.ok(request);
  assert.equal(
    oauthConsentFacts(request, {
      client_id: request.clientId,
      client_name: 'Claude',
      client_uri: 'https://anthropic.com',
    })?.clientHost,
    null,
  );
  assert.equal(
    oauthConsentFacts(request, {
      client_id: request.clientId,
      client_name: ' Note\u200b App\u200b ',
    })?.claimedName,
    'Note App',
  );
  assert.equal(
    oauthConsentFacts(request, { client_id: request.clientId })?.claimedName,
    'No name given',
  );
});

await test('every loopback form and a native app get the local app warning', () => {
  for (const redirect_uri of [
    'http://localhost:3000/callback',
    'http://127.0.0.1:3000/callback',
    'http://127.20.30.40:3000/callback',
    'http://[::1]:3000/callback',
    'note-client:/callback',
  ]) {
    const request = oauthRequest(search({ redirect_uri }));
    assert.ok(request);
    const facts = oauthConsentFacts(request, { client_id: request.clientId });
    assert.ok(facts);
    assert.equal(
      facts.localWarning,
      'Your answer goes to an app on this computer.',
    );
  }
  const remote = oauthRequest(
    search({ redirect_uri: 'https://localhost.example/callback' }),
  );
  assert.ok(remote);
  assert.equal(
    oauthConsentFacts(remote, { client_id: remote.clientId })?.localWarning,
    null,
  );
});

await test('read is the default reduction and never adds background or write scope', () => {
  const request = oauthRequest(search());
  assert.ok(request);
  assert.equal(
    oauthAcceptedScope(request, { notes: 'read', tasks: 'none' }),
    'notes:read offline_access',
  );
  assert.equal(
    oauthAcceptedScope(request, { notes: 'write', tasks: 'none' }),
    'notes:read notes:write offline_access',
  );
  const read = oauthRequest(search({ scope: 'notes:read' }));
  assert.ok(read);
  assert.deepEqual(read.requested, { notes: 'read', tasks: 'none' });
  assert.equal(
    oauthAcceptedScope(read, { notes: 'write', tasks: 'none' }),
    'notes:read',
  );
  assert.deepEqual(
    oauthConsentFacts(read, { client_id: read.clientId })?.requested,
    { notes: 'read', tasks: 'none' },
  );
});

await test('consent says how long the app stays connected', () => {
  const duration = (scope: string) => {
    const request = oauthRequest(search({ scope }));
    assert.ok(request);
    return oauthConsentFacts(request, { client_id: request.clientId })
      ?.duration;
  };
  assert.match(duration('notes:read offline_access') ?? '', /until you remove/);
  assert.match(duration('notes:read') ?? '', /one hour/);
});

await test('an incomplete or ambiguous request shows no Allow action', () => {
  for (const raw of [
    '',
    search({ sig: '' }),
    search({ scope: 'notes:write' }),
    search({ scope: 'notes:read admin' }),
    search({ redirect_uri: 'javascript:alert(1)' }),
    search({ redirect_uri: 'https://brand.example@evil.example/callback' }),
    search({ redirect_uri: '//evil.example/callback' }),
    `${search()}&client_id=other`,
    `${search()}&scope=notes:read`,
    `${search()}&sig=other`,
    `${search()}&state=${'x'.repeat(4096)}`,
  ])
    assert.equal(oauthRequest(raw), null, raw);
  assert.deepEqual(oauthPageStep({ status: 'signed-in', account: null }, ''), {
    kind: 'invalid',
  });
});

const active = {
  revision: 1,
  standing: 'active',
  removalAt: null,
  trialEndsAt: null,
  trialState: 'none',
  limitBytes: 0,
  textLimitBytes: null,
  publishedTransferLimitBytes: null,
  downloadLimitBytes: null,
  memberLimit: null,
  features: { teams: true, collaboration: true },
} as const;

await test('sign-in opens the OAuth sign-in page with the exact signed query', () => {
  const raw = search({ state: 'one + two & three' }).replace('%20', '+');
  assert.deepEqual(
    oauthPageStep({ status: 'signed-out', account: null }, raw),
    { kind: 'sign-in', address: `${oauthSignInRoute}${raw}` },
  );
  assert.deepEqual(oauthPageStep({ status: 'loading', account: null }, raw), {
    kind: 'wait',
  });
});

await test('a locked account cannot consent and gets one next action', () => {
  for (const accountPortal of [true, false]) {
    const step = oauthPageStep(
      {
        status: 'signed-in',
        account: {
          controls: { ...active, standing: 'locked' },
          accountPortal,
          consentRequired: true,
        },
      },
      search(),
    );
    assert.equal(step.kind, 'locked');
    if (step.kind !== 'locked') throw new Error('Expected lock refusal.');
    assert.match(step.message, accountPortal ? /billing/ : /administrator/);
  }
});

await test('an account accepts the current terms before it sees the request', () => {
  const account = { controls: active, accountPortal: false };
  const step = (consentRequired: boolean) =>
    oauthPageStep(
      { status: 'signed-in', account: { ...account, consentRequired } },
      search(),
    );
  assert.deepEqual(step(true), { kind: 'terms' });
  const ready = step(false);
  assert.ok(ready.kind === 'ready');
  assert.equal(`?${ready.request.query}`, search());
});

await test('a failed Google sign-in gives back the exact signed request', () => {
  const signed = `${search({ state: 'a b', error: 'of-the-client' }).replace('&sig=signed-by-server', '')}&sig=abc%2Bd%3D`;
  const failure = 'error=access_denied&error_description=The+person+stopped';
  assert.deepEqual(oauthSignInQuery(`${signed}&${failure}`), {
    request: signed.slice(1),
    failure,
  });
  assert.deepEqual(oauthSignInQuery(signed), {
    request: signed.slice(1),
    failure: '',
  });
});

await test('only the failure comes off, so each other change stays in the request', () => {
  const signed = 'client_id=a&scope=b&sig=c';
  for (const changed of [
    `${signed}&client_id=other`,
    `${signed}&error=x&redirect_uri=y`,
    `${signed}&errors=x`,
    'client_id=a&error=x',
    'error=x',
    '',
  ])
    assert.deepEqual(oauthSignInQuery(`?${changed}`), {
      request: changed,
      failure: '',
    });
});

await test('provider errors expose no code or raw description', () => {
  assert.equal(
    oauthFailureMessage(
      { error: 'invalid_request', error_description: 'oauth_grant_limit' },
      400,
    ),
    'This account has too many connected apps. Open Settings and remove an app, then try again.',
  );
  for (const error of [
    null,
    { error_description: 'oauth_grant_limit' },
    { error: 'server_error', error_description: 'raw-stack <script>' },
  ])
    assert.equal(oauthFailureMessage(error, 400), oauthInvalidMessage);
  assert.match(
    oauthFailureMessage({ error_description: 'secret' }, 503),
    /connection/,
  );
});

await test('consent keeps each previous area choice and limits both rows to the request', () => {
  const request = oauthRequest(
    search({ scope: 'notes:read notes:write tasks:read offline_access' }),
  );
  assert.ok(request);
  assert.deepEqual(initialOAuthAccess(request.requested, ['notes:read']), {
    notes: 'read',
    tasks: 'read',
  });
  assert.equal(
    oauthAcceptedScope(request, { notes: 'none', tasks: 'write' }),
    'tasks:read offline_access',
  );
  assert.equal(
    oauthAcceptedScope(request, { notes: 'none', tasks: 'none' }),
    '',
  );
});

await test('the footer has no sign-in link that loses the request of an app', () => {
  assert.equal(footerSignInAddress(search()), null);
  assert.equal(footerSignInAddress(''), '/login');
  assert.equal(footerSignInAddress('?ref=hn'), '/login?ref=hn');
});
