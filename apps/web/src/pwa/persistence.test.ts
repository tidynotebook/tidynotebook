import assert from 'node:assert/strict';
import test from 'node:test';
import {
  persistenceAtRiskMessage,
  persistenceAtRiskUnusedMessage,
  persistenceNotice,
  persistenceQuietMessage,
  persistenceQuietUnusedMessage,
  readPersistenceOutcome,
  removesUnusedData,
  type PersistenceRequest,
} from './persistence.ts';

/** A device whose browser refused, with no work that waits. */
const refused = {
  outcome: 'denied',
  closed: false,
  unsentWork: false,
  sending: true,
  removesUnused: false,
} as const;

await test('a refusal with no work at risk is one quiet notice', () => {
  // The defect this covers: every refusal showed a large problem notice above
  // every page, though the server kept every note and nothing was at risk.
  assert.deepEqual(persistenceNotice(refused), {
    kind: 'quiet',
    message: persistenceQuietMessage,
  });
  // Work that can go to the server now is not at risk either.
  assert.equal(
    persistenceNotice({ ...refused, unsentWork: true, sending: true }).kind,
    'quiet',
  );
});

await test('a closed quiet notice does not come back on the device', () => {
  assert.deepEqual(persistenceNotice({ ...refused, closed: true }), {
    kind: 'none',
  });
});

await test('work that is on this device alone is at risk and says so', () => {
  const offline = { ...refused, unsentWork: true, sending: false };
  assert.deepEqual(persistenceNotice(offline), {
    kind: 'at-risk',
    message: persistenceAtRiskMessage,
  });
  // Closing the fact is not accepting a loss.
  assert.equal(persistenceNotice({ ...offline, closed: true }).kind, 'at-risk');
});

await test('a browser that removes unused data says so in both notices', () => {
  const unused = { ...refused, removesUnused: true };
  assert.deepEqual(persistenceNotice(unused), {
    kind: 'quiet',
    message: persistenceQuietUnusedMessage,
  });
  assert.deepEqual(
    persistenceNotice({ ...unused, unsentWork: true, sending: false }),
    { kind: 'at-risk', message: persistenceAtRiskUnusedMessage },
  );
});

await test('only a tab of Safari on an Apple device removes unused data', () => {
  const phone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const mac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  for (const agent of [
    `${phone} Version/18.5 Mobile/15E148 Safari/604.1`,
    `${mac} Version/18.5 Safari/605.1.15`,
  ]) {
    assert.equal(removesUnusedData(agent, false), true, agent);
    assert.equal(removesUnusedData(agent, true), false, agent);
  }
  for (const agent of [
    `${phone} Mobile/15E148`,
    `${phone} CriOS/138.0.7204.119 Mobile/15E148 Safari/604.1`,
    `${phone} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`,
    `${phone} Version/18.0 EdgiOS/138.0.3351.65 Mobile/15E148 Safari/604.1`,
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  ])
    assert.equal(removesUnusedData(agent, false), false, agent);
});

await test('only a refusal speaks', () => {
  for (const outcome of ['granted', 'unsupported', null] as const)
    for (const unsentWork of [false, true])
      assert.deepEqual(
        persistenceNotice({
          outcome,
          closed: false,
          unsentWork,
          sending: false,
          removesUnused: true,
        }),
        { kind: 'none' },
      );
});

await test('a stored outcome is read and anything else is not asked yet', () => {
  for (const outcome of ['granted', 'denied', 'unsupported'] as const)
    assert.equal(readPersistenceOutcome(outcome), outcome);
  for (const value of [null, '', 'no', 'DENIED'])
    assert.equal(readPersistenceOutcome(value), null);
  const typed: PersistenceRequest | null = readPersistenceOutcome('denied');
  assert.equal(typed, 'denied');
});

await test('each sentence states the fact and the next step plainly', () => {
  for (const message of [
    persistenceQuietMessage,
    persistenceAtRiskMessage,
    persistenceQuietUnusedMessage,
    persistenceAtRiskUnusedMessage,
  ]) {
    assert.doesNotMatch(message, /persistent storage|durable|evict/i);
    assert.doesNotMatch(message, /[–—]/);
    assert.ok(message.endsWith('.'));
  }
  assert.match(persistenceAtRiskMessage, /Keep this tab open/);
  assert.match(persistenceAtRiskUnusedMessage, /Keep this tab open/);
});
