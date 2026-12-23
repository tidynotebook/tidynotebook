import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogger, createMemorySink } from '@tidynotebook/logging';
import { AttemptCounters } from '../plugins/attempt-store.ts';
import { createStrangerMail } from './mail-budgets.ts';

const windowSeconds = 3600;

/** The mailer of a person with no session, with one message for a mailbox. */
function installation() {
  const { sink, records } = createMemorySink();
  const state: { send: () => Promise<void> } = {
    send: () => Promise.resolve(),
  };
  const send = () => state.send();
  const returned: string[] = [];
  const mailer = createStrangerMail({
    mail: {
      available: () => Promise.resolve(true),
      current: () => Promise.resolve({ send }),
      send,
    },
    attempts: new AttemptCounters(),
    giveBack: (key) => {
      returned.push(key);
      return Promise.resolve();
    },
    limit: { windowSeconds, max: 1 },
    logger: createLogger(sink),
  });
  return {
    state,
    returned,
    dropped: () => records.length,
    send: (to: string) =>
      mailer.send({ to, subject: 'Subject', text: 'Text', html: '' }),
  };
}

await test('every spelling of one mailbox shares one budget', async () => {
  const setup = installation();
  await setup.send('a.person@gmail.com');
  assert.equal(setup.dropped(), 0);
  await setup.send('aperson+notes@gmail.com');
  assert.equal(setup.dropped(), 1);
  await setup.send('another@gmail.com');
  assert.equal(setup.dropped(), 1);
});

await test('a refused message goes back to its own window only', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const setup = installation();
  const refused = new Error('refused');
  setup.state.send = () => Promise.reject(refused);
  await assert.rejects(setup.send('a@notes.invalid'), refused);
  assert.equal(setup.returned.length, 1);
  setup.state.send = () => {
    t.mock.timers.tick(windowSeconds * 1000);
    return Promise.reject(refused);
  };
  await assert.rejects(setup.send('b@notes.invalid'), refused);
  assert.equal(setup.returned.length, 1);
});
