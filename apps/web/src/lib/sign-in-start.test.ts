import assert from 'node:assert/strict';
import test from 'node:test';
import {
  askSetupStatus,
  keepSetupStatus,
  knownSetupStatus,
  readSetupStatus,
  startsAtSignIn,
} from './sign-in-start.ts';

type Answer = ReturnType<typeof readSetupStatus>;

function createRead() {
  const answers: Answer[] = [];
  return {
    answers,
    read: (): Answer => {
      const answer: Answer = new Promise(() => {});
      answers.push(answer);
      return answer;
    },
  };
}

await test('the first read takes the answer of the start, and the next read asks again', () => {
  const { answers, read } = createRead();
  askSetupStatus(read);
  assert.equal(readSetupStatus(read), answers[0]);
  assert.equal(answers.length, 1);
  assert.equal(readSetupStatus(read), answers[1]);
  assert.equal(answers.length, 2);
});

await test('an old answer of the start does not count', (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { answers, read } = createRead();
  askSetupStatus(read);
  context.mock.timers.tick(30_000);
  assert.equal(readSetupStatus(read), answers[1]);
});

await test('only an address behind the session starts at sign-in', () => {
  for (const path of ['/', '/login', '/w/one/tasks'])
    assert.equal(startsAtSignIn(path), true, path);
  for (const path of ['/signup', '/forgot-password', '/legal/terms', '/walk'])
    assert.equal(startsAtSignIn(path), false, path);
});

await test('the next page keeps the answer of an installation with an account', () => {
  const answer = {
    initialized: true,
    setupCodeRequired: false,
    openRegistration: true,
    passwordReset: true,
    legalDocuments: null,
    googleSignIn: false,
    googleAccountButton: null,
    newAccountTrialSeconds: null,
    turnstileSiteKey: null,
    analytics: null,
    errorReports: false,
  };
  assert.equal(knownSetupStatus(), null);
  keepSetupStatus(answer);
  assert.equal(knownSetupStatus(), answer);
  keepSetupStatus({ ...answer, initialized: false });
  assert.equal(knownSetupStatus(), null);
});
