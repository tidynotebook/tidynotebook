import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogger, createMemorySink } from '@tidynotebook/logging';
import type { MailMessage } from '@tidynotebook/mail';
import {
  createMailGate,
  hostedMailQuota,
  type MailQuota,
} from './mail-quota.ts';
import { MailQuotaError, type MailPriority } from './mail.ts';

const message: MailMessage = {
  to: 'person@notes.invalid',
  subject: 'Subject',
  text: 'Text',
  html: '<p>Text</p>',
};

/** A gate over a count in memory, with a mail service that can refuse. */
function installation(
  quota: MailQuota | null,
  start: { readonly day: number; readonly month: number },
) {
  const { sink, records } = createMemorySink();
  const count = { ...start };
  const state: { refusal: Error | null; countFails: boolean } = {
    refusal: null,
    countFails: false,
  };
  let delivered = 0;
  const read = () =>
    state.countFails
      ? Promise.reject(new Error('database'))
      : Promise.resolve({ ...count });
  const gate = createMailGate({
    quota,
    counter: {
      mailSent: read,
      countMail: () => {
        count.day += 1;
        count.month += 1;
        return read();
      },
    },
    logger: createLogger(sink),
  });
  const transport = gate.guard({
    send: () => {
      if (state.refusal !== null) return Promise.reject(state.refusal);
      delivered += 1;
      return Promise.resolve();
    },
  });
  return {
    gate,
    count,
    state,
    delivered: () => delivered,
    send: (priority?: MailPriority) => transport.send(message, priority),
    events: () =>
      records.map(({ event, source, reason, period, sent }) => ({
        event,
        ...(source === undefined ? {} : { source, reason }),
        ...(period === undefined ? {} : { period, sent }),
      })),
  };
}

const budgetRefusal = {
  event: 'mail.failed',
  source: 'budget',
  reason: 'quota',
};

await test('the hosted quota is the one of Resend Pro, with warnings for Resend Free', () => {
  assert.deepEqual(hostedMailQuota, {
    dayLimit: null,
    monthLimit: 50_000,
    recoveryShare: 0.1,
    dayWarnings: [70, 90],
    monthWarnings: [0.5, 0.8],
  });
});

await test('a day of more than 100 messages goes, and warns at 70 and at 90', async () => {
  const setup = installation(hostedMailQuota, { day: 0, month: 0 });
  for (let sent = 0; sent < 150; sent += 1) await setup.send();
  assert.equal(setup.delivered(), 150);
  assert.deepEqual(setup.events(), [
    { event: 'mail.quota_near', period: 'day', sent: 70 },
    { event: 'mail.quota_near', period: 'day', sent: 90 },
  ]);
});

await test('the month warns at half and at 80 percent of its budget', async () => {
  for (const sent of [25_000, 40_000]) {
    const setup = installation(hostedMailQuota, { day: 200, month: sent - 2 });
    for (let more = 0; more < 4; more += 1) await setup.send();
    assert.deepEqual(setup.events(), [
      { event: 'mail.quota_near', period: 'month', sent },
    ]);
  }
});

await test('a password reset uses the part that other messages leave', async () => {
  const setup = installation(hostedMailQuota, { day: 1, month: 44_999 });
  await setup.send();
  assert.equal(await setup.gate.hasRoom(), false);
  await assert.rejects(setup.send(), MailQuotaError);
  assert.equal(await setup.gate.hasRoom('recovery'), true);
  await setup.send('recovery');
  assert.equal(setup.delivered(), 2);
  setup.count.month = 50_000;
  await assert.rejects(setup.send('recovery'), MailQuotaError);
  assert.equal(setup.delivered(), 2);
  assert.deepEqual(setup.events(), [
    budgetRefusal,
    budgetRefusal,
    budgetRefusal,
  ]);
});

await test('a daily limit keeps the same part for a password reset', async () => {
  const setup = installation(
    { ...hostedMailQuota, dayLimit: 100 },
    { day: 90, month: 90 },
  );
  await assert.rejects(setup.send(), MailQuotaError);
  await setup.send('recovery');
  setup.count.day = 100;
  await assert.rejects(setup.send('recovery'), MailQuotaError);
  assert.equal(setup.delivered(), 1);
});

await test('a refusal of the mail service is reported and not counted', async () => {
  const setup = installation(hostedMailQuota, { day: 100, month: 100 });
  setup.state.refusal = new Error(
    'You have exceeded your daily email sending quota.',
  );
  await assert.rejects(setup.send(), setup.state.refusal);
  setup.state.refusal = Object.assign(new Error('x'), { code: 'EAUTH' });
  await assert.rejects(setup.send('recovery'), setup.state.refusal);
  assert.deepEqual(setup.count, { day: 100, month: 100 });
  assert.deepEqual(setup.events(), [
    { event: 'mail.failed', source: 'provider', reason: 'quota' },
    { event: 'mail.failed', source: 'provider', reason: 'authentication' },
  ]);
});

await test('a count that fails stops no message', async () => {
  const setup = installation(hostedMailQuota, { day: 0, month: 0 });
  setup.state.countFails = true;
  await setup.send();
  assert.equal(setup.delivered(), 1);
  assert.deepEqual(setup.events(), [
    { event: 'mail.count_failed' },
    { event: 'mail.count_failed' },
  ]);
});

await test('an installation with no quota counts nothing and reports a failure', async () => {
  const setup = installation(null, { day: 69, month: 60_000 });
  await setup.send();
  assert.deepEqual(setup.count, { day: 69, month: 60_000 });
  setup.state.refusal = new Error('x');
  await assert.rejects(setup.send());
  assert.deepEqual(setup.events(), [
    { event: 'mail.failed', source: 'provider', reason: 'other' },
  ]);
});
