import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readTurnstileConfig,
  turnstilePasses,
  type TurnstileQuery,
} from './turnstile.ts';

const config = { siteKey: '1x00000000000000000000AA', secretKey: 'secret-key' };

await test('the check is off unless the operator turns it on', () => {
  assert.deepEqual(
    readTurnstileConfig({}, 'TIDYNOTEBOOK_TURNSTILE_SECRET_KEY'),
    {
      ok: true,
      config: null,
    },
  );
  assert.deepEqual(
    readTurnstileConfig(
      {
        TIDYNOTEBOOK_SIGNUP_TURNSTILE: 'off',
        TIDYNOTEBOOK_TURNSTILE_SITE_KEY: 'site',
        TIDYNOTEBOOK_TURNSTILE_SECRET_KEY: 'secret',
      },
      'TIDYNOTEBOOK_TURNSTILE_SECRET_KEY',
    ),
    { ok: true, config: null },
  );
});

await test('a check that is on needs both keys, and a message holds no value', () => {
  const read = readTurnstileConfig(
    {
      TIDYNOTEBOOK_SIGNUP_TURNSTILE: 'on',
      TIDYNOTEBOOK_TURNSTILE_SECRET_KEY: 'has space',
    },
    'TIDYNOTEBOOK_TURNSTILE_SECRET_KEY_FILE',
  );
  assert.equal(read.ok, false);
  const issues = read.ok ? [] : read.issues;
  assert.equal(issues.length, 2);
  assert.match(issues[0] ?? '', /^TIDYNOTEBOOK_TURNSTILE_SITE_KEY:/);
  assert.match(issues[1] ?? '', /^TIDYNOTEBOOK_TURNSTILE_SECRET_KEY_FILE:/);
  assert.ok(!issues.join(' ').includes('has space'));
  assert.deepEqual(
    readTurnstileConfig(
      {
        TIDYNOTEBOOK_SIGNUP_TURNSTILE: 'on',
        TIDYNOTEBOOK_TURNSTILE_SITE_KEY: config.siteKey,
        TIDYNOTEBOOK_TURNSTILE_SECRET_KEY: config.secretKey,
      },
      'TIDYNOTEBOOK_TURNSTILE_SECRET_KEY',
    ),
    { ok: true, config },
  );
});

await test('a token passes only when the service accepts it for this action', async () => {
  const asked: TurnstileQuery[] = [];
  const answer =
    (body: unknown) =>
    (query: TurnstileQuery): Promise<unknown> => {
      asked.push(query);
      return Promise.resolve(body);
    };
  assert.equal(
    await turnstilePasses(
      config,
      'token',
      '192.0.2.1',
      answer({ success: true, action: 'signup' }),
    ),
    true,
  );
  assert.deepEqual(asked, [
    { secret: 'secret-key', response: 'token', remoteip: '192.0.2.1' },
  ]);
  assert.equal(
    await turnstilePasses(config, 'token', '', answer({ success: true })),
    true,
  );
  assert.equal(
    await turnstilePasses(
      config,
      'token',
      '',
      answer({ success: true, action: 'login' }),
    ),
    false,
  );
  assert.equal(
    await turnstilePasses(config, 'token', '', answer({ success: false })),
    false,
  );
  assert.equal(await turnstilePasses(config, 'token', '', answer(null)), false);
});

await test('no token, a long token and a failed service do not pass', async () => {
  let asked = 0;
  const verify = (): Promise<unknown> => {
    asked += 1;
    return Promise.resolve({ success: true });
  };
  assert.equal(await turnstilePasses(config, null, '', verify), false);
  assert.equal(await turnstilePasses(config, '', '', verify), false);
  assert.equal(
    await turnstilePasses(config, 'x'.repeat(2049), '', verify),
    false,
  );
  assert.equal(asked, 0);
  assert.equal(
    await turnstilePasses(config, 'token', '', () =>
      Promise.reject(new Error('down')),
    ),
    false,
  );
});
