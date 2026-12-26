import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  ConsentVersions,
  LegalDocuments,
  RegistrationPolicy,
  RegistrationRequest,
} from '@tidynotebook/core';
import type { MailMessage } from '@tidynotebook/mail';
import {
  readVerification,
  sendSignUpMessage,
  signUpOpen,
  verifyOpen,
  type IdentityUser,
  type IdentityUsers,
  type OpenRegistrationDependencies,
  type SignUpLetter,
} from './open-registration.ts';
import { createSignUpChallenges } from './proof-of-work.ts';
import { registrationKey } from './registration.ts';
import { createVerificationTokens } from './verification.ts';

const secret = 'open-registration-test-secret-0123456789';
const documents: LegalDocuments = {
  terms: { url: 'https://notes.invalid/terms', version: '2026-12' },
  privacy: { url: 'https://notes.invalid/privacy', version: '4' },
};
const consent: ConsentVersions = {
  termsVersion: '2026-12',
  privacyVersion: '4',
};
const ownerPassword = 'the owner chooses this password';
const leakedPassword = 'a password that leaked long ago';

/** One stored identity user of the fake store. */
type StoredUser = IdentityUser & { password: string | null };

/** An installation with open registration, in memory. */
function installation(options?: {
  readonly documents?: LegalDocuments | null;
}) {
  const users = new Map<string, StoredUser>();
  const accounts = new Map<string, string>();
  const consents: { accountId: string; consent: ConsentVersions }[] = [];
  const sent: MailMessage[] = [];
  const budget = { left: Infinity };
  let policy: RegistrationPolicy = 'open';
  let next = 0;
  const identityUsers: IdentityUsers = {
    byId: (id) => Promise.resolve(users.get(id) ?? null),
    byEmail: (email) =>
      Promise.resolve(
        [...users.values()].find((user) => user.email === email) ?? null,
      ),
    createPending: (email, _name, replaced) => {
      if (replaced !== null) users.delete(replaced);
      next += 1;
      const id = `user-${String(next)}`;
      users.set(id, { id, email, emailVerified: false, password: null });
      return Promise.resolve(id);
    },
    removePending: (id) => {
      users.delete(id);
      return Promise.resolve();
    },
    setPassword: (id, hash) => {
      const user = users.get(id);
      if (user !== undefined) users.set(id, { ...user, password: hash });
      return Promise.resolve();
    },
    markVerified: (id) => {
      const user = users.get(id);
      if (user !== undefined) users.set(id, { ...user, emailVerified: true });
      return Promise.resolve();
    },
    hash: (password) => Promise.resolve(`hash:${password}`),
  };
  const send = (message: MailMessage): Promise<void> => {
    sent.push(message);
    return Promise.resolve();
  };
  const dependencies: OpenRegistrationDependencies = {
    users: identityUsers,
    identity: {
      register: (request: RegistrationRequest) => {
        if (policy !== 'open') return Promise.resolve(null);
        accounts.set(request.authUserId, request.accountId);
        return Promise.resolve(request.accountId);
      },
      invitationAddress: () => Promise.resolve(null),
      invitationUsed: () => Promise.resolve(false),
      registrationPolicy: () => Promise.resolve(policy),
      accountOf: (id) => Promise.resolve(accounts.get(id) ?? null),
    },
    recordConsent: (accountId, given) => {
      consents.push({ accountId, consent: given });
      return Promise.resolve();
    },
    documents: () => Promise.resolve(options?.documents ?? null),
    mail: {
      supportUrl: null,
      available: () => Promise.resolve(true),
      current: () => Promise.resolve({ supportUrl: null, send }),
      send,
      reserve: () => {
        if (budget.left === 0) return Promise.resolve(null);
        budget.left -= 1;
        return Promise.resolve({
          send,
          giveBack: () => {
            budget.left += 1;
            return Promise.resolve();
          },
        });
      },
    },
    origin: 'https://notes.invalid',
    pendingHours: 24,
    tokens: createVerificationTokens(secret),
    breached: (password) => Promise.resolve(password === leakedPassword),
    canonicalOwner: () => Promise.resolve(null),
    challenges: {
      ...createSignUpChallenges(secret, 8),
      check: () => Promise.resolve(null),
    },
    humanCheck: null,
    useChallenge: () => Promise.resolve(true),
    newAccount: {
      limitBytes: 1_000_000n,
      standing: 'active',
      removeAfterSeconds: null,
    },
    serialize: (_key, run) => run(),
    clock: () => new Date('2026-12-13T12:00:00.000Z'),
  };
  return {
    dependencies,
    users,
    accounts,
    consents,
    sent,
    budget,
    closeRegistration: () => {
      policy = 'invitation';
    },
  };
}

/** Signs up an address, and answers the token of the link that it sends. */
async function signUp(
  dependencies: OpenRegistrationDependencies,
  email: string,
  ref: string | null = null,
): Promise<{
  readonly letter: SignUpLetter | null;
  readonly message: MailMessage | null;
  readonly token: string;
}> {
  const taken = await signUpOpen(dependencies, {
    email,
    name: null,
    proof: { challenge: 'challenge', solution: 'solution' },
    turnstileToken: null,
    clientAddress: '192.0.2.1',
    ref,
  });
  assert.equal(taken.ok, true);
  const letter = taken.ok ? taken.value : null;
  const message = letter?.message ?? null;
  const token = /\/verify(?:\?ref=[a-z0-9-]+)?#([A-Za-z0-9_.-]+)/.exec(
    message?.text ?? '',
  )?.[1];
  return { letter, message, token: token ?? '' };
}

await test('a sign-up takes an address only and makes a pending user with no password', async () => {
  const setup = installation();
  const { message, token } = await signUp(
    setup.dependencies,
    'owner@notes.invalid',
  );
  assert.equal(message?.to, 'owner@notes.invalid');
  assert.notEqual(token, '');
  const [user] = [...setup.users.values()];
  assert.equal(user?.password, null);
  assert.equal(user?.emailVerified, false);
  assert.equal(setup.accounts.size, 0);
});

/** Signs up an address and sends its message, as the route does. */
async function signUpAndSend(
  setup: ReturnType<typeof installation>,
  send: (message: MailMessage) => Promise<void>,
  waitMs?: number,
) {
  let failures = 0;
  const { letter, token } = await signUp(
    setup.dependencies,
    'owner@notes.invalid',
  );
  assert.ok(letter !== null);
  const answer = await sendSignUpMessage(
    setup.dependencies,
    { ...letter, send },
    {
      mailFailed: () => {
        failures += 1;
      },
      removalFailed: () => assert.fail('the removal failed'),
    },
    waitMs,
  );
  return { answer, token, failures: () => failures };
}

const paused = {
  ok: false,
  error: { code: 'sign_ups_paused', fileIds: [] },
};

await test('a sign-up answers after the mail service took its message, and its pending user stays', async () => {
  const setup = installation();
  const { answer, failures } = await signUpAndSend(setup, (message) =>
    setup.dependencies.mail.send(message),
  );
  assert.deepEqual(answer, { ok: true, value: null });
  assert.equal(setup.sent.length, 1);
  assert.equal(failures(), 0);
  assert.equal(setup.users.size, 1);
});

await test('a sign-up whose message the mail service refuses says so and leaves no pending user', async () => {
  const setup = installation();
  const { answer, failures } = await signUpAndSend(setup, () =>
    Promise.reject(
      new Error('You have exceeded your daily email sending quota.'),
    ),
  );
  assert.deepEqual(answer, paused);
  assert.equal(failures(), 1);
  assert.equal(setup.users.size, 0);
});

await test('a mail service that does not confirm the message in time counts as a refusal', async () => {
  for (const settle of ['resolve', 'reject'] as const) {
    const setup = installation();
    const slow = Promise.withResolvers<void>();
    const { answer, failures, token } = await signUpAndSend(
      setup,
      () => slow.promise,
      1,
    );
    assert.deepEqual(answer, paused);
    assert.equal(setup.users.size, 0);
    if (settle === 'resolve') slow.resolve();
    else slow.reject(new Error('timeout'));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(failures(), 1);
    const read = await readVerification(setup.dependencies, token);
    assert.equal(!read.ok && read.error.code, 'verification_invalid');
  }
});

await test('a refused message removes no user that an account links or that a later sign-up made', async () => {
  const linked = installation();
  const { answer } = await signUpAndSend(linked, () => {
    linked.accounts.set('user-1', 'account');
    return Promise.reject(new Error('refused'));
  });
  assert.deepEqual(answer, paused);
  assert.equal(linked.users.size, 1);

  const replaced = installation();
  await signUpAndSend(replaced, async () => {
    await signUp(replaced.dependencies, 'owner@notes.invalid');
    throw new Error('refused');
  });
  assert.deepEqual([...replaced.users.keys()], ['user-2']);
});

await test('the removal of a pending user waits for the lock of its address', async () => {
  const setup = installation();
  const { letter } = await signUp(setup.dependencies, 'owner@notes.invalid');
  assert.ok(letter !== null);
  const locks: string[] = [];
  await sendSignUpMessage(
    {
      ...setup.dependencies,
      serialize: (key, run) => {
        locks.push(key);
        assert.equal(setup.users.size, 1);
        return run();
      },
    },
    { ...letter, send: () => Promise.reject(new Error('refused')) },
    {
      mailFailed: () => {},
      removalFailed: () => assert.fail('the removal failed'),
    },
  );
  assert.deepEqual(locks, [registrationKey('owner@notes.invalid')]);
  assert.equal(setup.users.size, 0);
});

await test('a removal that fails keeps the answer of the refused message and is told', async () => {
  const setup = installation();
  const { letter } = await signUp(setup.dependencies, 'owner@notes.invalid');
  assert.ok(letter !== null);
  const refused = {
    ...letter,
    send: () => Promise.reject(new Error('refused')),
  };
  const broken = new Error('database');
  for (const dependencies of [
    {
      ...setup.dependencies,
      users: {
        ...setup.dependencies.users,
        removePending: () => Promise.reject(broken),
      },
    },
    { ...setup.dependencies, serialize: () => Promise.reject(broken) },
  ]) {
    const told: unknown[] = [];
    const answer = await sendSignUpMessage(dependencies, refused, {
      mailFailed: () => told.push('mail'),
      removalFailed: (error) => told.push(error),
    });
    assert.deepEqual(answer, paused);
    assert.deepEqual(told, ['mail', broken]);
  }
});

await test('a stranger who signs up with the address of another person can never set its password', async () => {
  const setup = installation();
  // The stranger signs up and never reads the mail of the address.
  const { token } = await signUp(setup.dependencies, 'owner@notes.invalid');
  // The owner of the address opens the link and chooses the password.
  const read = await readVerification(setup.dependencies, token);
  assert.deepEqual(read, {
    ok: true,
    value: { email: 'owner@notes.invalid', verified: false },
  });
  const made = await verifyOpen(setup.dependencies, token, {
    password: ownerPassword,
    consent: null,
  });
  assert.equal(made.ok, true);
  assert.equal(made.ok && made.value.created, true);
  const [user] = [...setup.users.values()];
  assert.equal(user?.password, `hash:${ownerPassword}`);
  assert.equal(user?.emailVerified, true);
  assert.equal(setup.accounts.size, 1);
});

await test('the first use of a link needs a password that sign-in accepts', async () => {
  const setup = installation();
  const { token } = await signUp(setup.dependencies, 'owner@notes.invalid');
  for (const password of [null, 'too short'])
    assert.deepEqual(
      await verifyOpen(setup.dependencies, token, { password, consent: null }),
      {
        ok: false,
        error: { code: 'verification_password_required', fileIds: [] },
      },
    );
  const leaked = await verifyOpen(setup.dependencies, token, {
    password: leakedPassword,
    consent: null,
  });
  assert.equal(!leaked.ok && leaked.error.code, 'password_breached');
  assert.equal(setup.accounts.size, 0);
  assert.equal([...setup.users.values()][0]?.password, null);
});

await test('the person at the link accepts the legal documents', async () => {
  const setup = installation({ documents });
  const { token } = await signUp(setup.dependencies, 'owner@notes.invalid');
  for (const given of [
    null,
    { termsVersion: '2026-11', privacyVersion: '4' },
  ]) {
    const refused = await verifyOpen(setup.dependencies, token, {
      password: ownerPassword,
      consent: given,
    });
    assert.equal(!refused.ok && refused.error.code, 'consent_required');
  }
  assert.equal(setup.accounts.size, 0);
  const made = await verifyOpen(setup.dependencies, token, {
    password: ownerPassword,
    consent,
  });
  assert.equal(made.ok, true);
  assert.deepEqual(setup.consents, [
    { accountId: made.ok ? made.value.accountId : '', consent },
  ]);
});

await test('a later use of a link answers the account and ignores its password', async () => {
  const setup = installation();
  const { token } = await signUp(setup.dependencies, 'owner@notes.invalid');
  const first = await verifyOpen(setup.dependencies, token, {
    password: ownerPassword,
    consent: null,
  });
  const second = await verifyOpen(setup.dependencies, token, {
    password: 'somebody else chooses this one',
    consent: null,
  });
  assert.equal(second.ok && second.value.created, false);
  assert.equal(
    second.ok && second.value.accountId,
    first.ok && first.value.accountId,
  );
  assert.equal([...setup.users.values()][0]?.password, `hash:${ownerPassword}`);
  assert.deepEqual(await readVerification(setup.dependencies, token), {
    ok: true,
    value: { email: 'owner@notes.invalid', verified: true },
  });
});

await test('a sign-up over the mail budget keeps the earlier link and makes no pending user', async () => {
  const setup = installation();
  const { token } = await signUp(setup.dependencies, 'owner@notes.invalid');
  setup.budget.left = 0;
  for (const email of ['owner@notes.invalid', 'new@notes.invalid']) {
    const { letter } = await signUp(setup.dependencies, email);
    assert.equal(letter, null);
  }
  assert.deepEqual([...setup.users.keys()], ['user-1']);
  assert.deepEqual(await readVerification(setup.dependencies, token), {
    ok: true,
    value: { email: 'owner@notes.invalid', verified: false },
  });
});

await test('a sign-up over the mail budget reads nothing about the address', async () => {
  const setup = installation();
  setup.budget.left = 0;
  const { letter } = await signUp(
    {
      ...setup.dependencies,
      users: {
        ...setup.dependencies.users,
        byEmail: () => assert.fail('the address was read'),
      },
      canonicalOwner: () => assert.fail('the address was read'),
    },
    'owner@notes.invalid',
  );
  assert.equal(letter, null);
});

await test('a sign-up that fails gives its message back to the budget', async () => {
  const setup = installation();
  setup.budget.left = 1;
  const broken = new Error('database');
  await assert.rejects(
    signUp(
      {
        ...setup.dependencies,
        users: {
          ...setup.dependencies.users,
          createPending: () => Promise.reject(broken),
        },
      },
      'owner@notes.invalid',
    ),
    broken,
  );
  assert.equal(setup.budget.left, 1);
});

await test('a new sign-up of a pending address replaces it, so the earlier link opens nothing', async () => {
  const setup = installation();
  const earlier = await signUp(setup.dependencies, 'owner@notes.invalid');
  const later = await signUp(setup.dependencies, 'owner@notes.invalid');
  assert.equal(setup.users.size, 1);
  const refused = {
    ok: false,
    error: { code: 'verification_invalid', fileIds: [] },
  };
  assert.deepEqual(
    await readVerification(setup.dependencies, earlier.token),
    refused,
  );
  assert.deepEqual(
    await verifyOpen(setup.dependencies, earlier.token, {
      password: ownerPassword,
      consent: null,
    }),
    refused,
  );
  const made = await verifyOpen(setup.dependencies, later.token, {
    password: ownerPassword,
    consent: null,
  });
  assert.equal(made.ok, true);
});

await test('the link alone brings the channel tag of the sign-up to the new account', async () => {
  const setup = installation();
  const owner = { password: ownerPassword, consent: null };
  const tagged = await signUp(setup.dependencies, 'a@notes.invalid', 'hn');
  const made = await verifyOpen(setup.dependencies, tagged.token, owner);
  assert.equal(made.ok && made.value.created, true);
  assert.equal(made.ok && made.value.ref, 'hn');
  // The page of an expired link reads the tag here, for a new link.
  assert.ok(tagged.message?.text.includes(`/verify?ref=hn#${tagged.token}`));
  const plain = await signUp(setup.dependencies, 'b@notes.invalid');
  const untagged = await verifyOpen(setup.dependencies, plain.token, owner);
  assert.equal(untagged.ok && untagged.value.created, true);
  assert.equal(untagged.ok && untagged.value.ref, null);
  assert.ok(plain.message?.text.includes(`/verify#${plain.token}`));
});

await test('a new sign-up of a pending address counts for its own channel tag', async () => {
  const setup = installation();
  await signUp(setup.dependencies, 'owner@notes.invalid', 'hn');
  const later = await signUp(
    setup.dependencies,
    'owner@notes.invalid',
    'reddit',
  );
  const made = await verifyOpen(setup.dependencies, later.token, {
    password: ownerPassword,
    consent: null,
  });
  assert.equal(made.ok && made.value.ref, 'reddit');
});

await test('a sign-up of an address with an account tells its owner and changes nothing', async () => {
  const setup = installation();
  const { token } = await signUp(setup.dependencies, 'owner@notes.invalid');
  await verifyOpen(setup.dependencies, token, {
    password: ownerPassword,
    consent: null,
  });
  const again = await signUp(setup.dependencies, 'owner@notes.invalid');
  assert.equal(again.message?.to, 'owner@notes.invalid');
  assert.equal(again.token, '');
  assert.equal(setup.users.size, 1);
  assert.equal([...setup.users.values()][0]?.password, `hash:${ownerPassword}`);
});

await test('a link of a closed installation makes no account', async () => {
  const setup = installation();
  const { token } = await signUp(setup.dependencies, 'owner@notes.invalid');
  setup.closeRegistration();
  const closed = {
    ok: false,
    error: { code: 'registration_closed', fileIds: [] },
  };
  assert.deepEqual(await readVerification(setup.dependencies, token), closed);
  assert.deepEqual(
    await verifyOpen(setup.dependencies, token, {
      password: ownerPassword,
      consent: null,
    }),
    closed,
  );
  assert.equal(setup.accounts.size, 0);
  assert.equal([...setup.users.values()][0]?.emailVerified, false);
});

await test('a forged token reads nothing', async () => {
  const setup = installation();
  assert.deepEqual(await readVerification(setup.dependencies, 'v1.a.b.-.c'), {
    ok: false,
    error: { code: 'verification_invalid', fileIds: [] },
  });
});
