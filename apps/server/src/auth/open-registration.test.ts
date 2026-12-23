import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  ConsentVersions,
  LegalDocuments,
  RegistrationPolicy,
  RegistrationRequest,
} from '@tidynotebook/core';
import type { MailMessage } from '@tidynotebook/mail';
import type { Mailer } from './mail.ts';
import {
  readVerification,
  sendSignUpMessage,
  signUpOpen,
  verifyOpen,
  type IdentityUser,
  type IdentityUsers,
  type OpenRegistrationDependencies,
} from './open-registration.ts';
import { createSignUpChallenges } from './proof-of-work.ts';
import { createVerificationTokens } from './verification.ts';

const message: MailMessage = {
  to: 'person@notes.invalid',
  subject: 'Confirm your address',
  text: 'Open the link.',
  html: '<p>Open the link.</p>',
};

function mailer(send: (message: MailMessage) => Promise<void>): Mailer {
  return {
    supportUrl: null,
    available: () => Promise.resolve(true),
    current: () => Promise.resolve({ supportUrl: null, send }),
    send,
  };
}

await test('a sign-up answers after the mail service took its message', async () => {
  const sent: MailMessage[] = [];
  const answer = await sendSignUpMessage(
    mailer((given) => {
      sent.push(given);
      return Promise.resolve();
    }),
    message,
    () => assert.fail('the message failed'),
  );
  assert.deepEqual(answer, { ok: true, value: null });
  assert.deepEqual(sent, [message]);
});

await test('a sign-up whose message the mail service refuses says so', async () => {
  const failures: unknown[] = [];
  const refused = new Error(
    'You have exceeded your daily email sending quota.',
  );
  const answer = await sendSignUpMessage(
    mailer(() => Promise.reject(refused)),
    message,
    (error) => failures.push(error),
  );
  assert.equal(!answer.ok && answer.error.code, 'sign_ups_paused');
  assert.deepEqual(failures, [refused]);
});

await test('a slow mail service does not hold the answer, and its failure is still told', async () => {
  const failures: unknown[] = [];
  const slow = Promise.withResolvers<void>();
  const answer = await sendSignUpMessage(
    mailer(() => slow.promise),
    message,
    (error) => failures.push(error),
    1,
  );
  assert.equal(answer.ok, true);
  assert.equal(failures.length, 0);
  slow.reject(new Error('timeout'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(failures.length, 1);
});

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
    mailRoom: () => Promise.resolve(true),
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
): Promise<{ readonly message: MailMessage | null; readonly token: string }> {
  const taken = await signUpOpen(dependencies, {
    email,
    name: null,
    proof: { challenge: 'challenge', solution: 'solution' },
    turnstileToken: null,
    clientAddress: '192.0.2.1',
    ref,
  });
  assert.equal(taken.ok, true);
  const message = taken.ok ? taken.value : null;
  const token = /\/verify(?:\?ref=[a-z0-9-]+)?#([A-Za-z0-9_.-]+)/.exec(
    message?.text ?? '',
  )?.[1];
  return { message, token: token ?? '' };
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

await test('a sign-up with no room in the mail quota makes no user', async () => {
  const setup = installation();
  const taken = await signUpOpen(
    { ...setup.dependencies, mailRoom: () => Promise.resolve(false) },
    {
      email: 'owner@notes.invalid',
      name: null,
      proof: { challenge: 'challenge', solution: 'solution' },
      turnstileToken: null,
      clientAddress: '192.0.2.1',
      ref: null,
    },
  );
  assert.equal(!taken.ok && taken.error.code, 'sign_ups_paused');
  assert.equal(setup.users.size, 0);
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
