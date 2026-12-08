import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { Mailer, MailMessage } from './mail.ts';
import { sendAfterAnswer } from './open-registration.ts';

const message: MailMessage = {
  to: 'person@notes.invalid',
  subject: 'Confirm your address',
  text: 'Open the link.',
  html: '<p>Open the link.</p>',
};

/** A response that is still open. */
function openResponse() {
  return Object.assign(new EventEmitter(), {
    writableFinished: false,
    destroyed: false,
  });
}

function mailer(send: (message: MailMessage) => Promise<void>): Mailer {
  return {
    supportUrl: null,
    available: () => Promise.resolve(true),
    current: () => Promise.resolve({ supportUrl: null, send }),
    send,
  };
}

await test('the message of a sign-up starts only after its answer is sent', async () => {
  const sent: MailMessage[] = [];
  const response = openResponse();
  sendAfterAnswer(
    response,
    mailer((given) => {
      sent.push(given);
      return Promise.resolve();
    }),
    message,
    () => assert.fail('the message failed'),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.length, 0);
  response.emit('finish');
  response.emit('close');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent, [message]);
});

await test('a failed message reaches only its log', async () => {
  const response = openResponse();
  const failures: unknown[] = [];
  sendAfterAnswer(
    response,
    mailer(() => Promise.reject(new Error('refused'))),
    message,
    (error) => failures.push(error),
  );
  response.emit('close');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(failures.length, 1);
});

await test('the message starts at once when the connection closed during the sign-up', async () => {
  for (const ended of [
    { writableFinished: false, destroyed: true },
    { writableFinished: true, destroyed: false },
  ]) {
    const sent: MailMessage[] = [];
    sendAfterAnswer(
      Object.assign(new EventEmitter(), ended),
      mailer((given) => {
        sent.push(given);
        return Promise.resolve();
      }),
      message,
      () => assert.fail('the message failed'),
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(sent, [message]);
  }
});
