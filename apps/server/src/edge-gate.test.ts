import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createEdgeGate,
  readEdgeProof,
  readInternalNetworks,
  type EdgeGateConfig,
  type GateOperation,
} from './edge-gate.ts';

const secret = 'a'.repeat(40);
const nextSecret = 'b'.repeat(40);
const proof = { header: 'x-edge-proof', secrets: [secret] };

function decide(
  config: EdgeGateConfig,
  peer: string | undefined,
  presented: string | readonly string[] | undefined,
  operation: GateOperation = 'other',
) {
  return createEdgeGate(config)({ peer, proof: presented, operation });
}

await test('a request through the edge with the secret passes', () => {
  const config = { proof, internalNetworks: null };
  assert.equal(decide(config, '100.64.0.9', secret), 'pass');
});

await test('a request without the secret or with a wrong one is refused', () => {
  const config = { proof, internalNetworks: null };
  assert.equal(decide(config, '100.64.0.9', undefined), 'refuse');
  assert.equal(decide(config, '100.64.0.9', `${secret}x`), 'refuse');
  assert.equal(decide(config, '100.64.0.9', ''), 'refuse');
  // A repeated header is never a proof.
  assert.equal(decide(config, '100.64.0.9', [secret, secret]), 'refuse');
});

await test('both secrets pass while one replaces the other', () => {
  const config = {
    proof: { header: 'x-edge-proof', secrets: [secret, nextSecret] },
    internalNetworks: null,
  };
  assert.equal(decide(config, '203.0.113.5', secret), 'pass');
  assert.equal(decide(config, '203.0.113.5', nextSecret), 'pass');
});

await test('a probe passes without the secret', () => {
  const config = { proof, internalNetworks: null };
  assert.equal(decide(config, '203.0.113.5', undefined, 'probe'), 'pass');
});

await test('an internal peer with no proof skips the proof check', () => {
  const config = { proof, internalNetworks: ['fd00::/8'] };
  assert.equal(decide(config, 'fd12:3456::7', undefined), 'pass');
  assert.equal(decide(config, '100.64.0.9', undefined), 'refuse');
});

await test('the operator API answers only an internal request', () => {
  const config = { proof, internalNetworks: ['fd00::/8', '10.0.0.0/8'] };
  assert.equal(decide(config, 'fd12::1', undefined, 'operator'), 'pass');
  assert.equal(
    decide(config, '::ffff:10.1.2.3', undefined, 'operator'),
    'pass',
  );
  // Through the platform edge, with or without the proof.
  assert.equal(decide(config, '100.64.0.9', undefined, 'operator'), 'hide');
  assert.equal(decide(config, '100.64.0.9', secret, 'operator'), 'hide');
  // A tunnel of the edge inside the private network still adds the proof.
  assert.equal(decide(config, 'fd12::1', secret, 'operator'), 'hide');
  assert.equal(decide(config, undefined, undefined, 'operator'), 'hide');
});

await test('with no internal networks the operator API keeps its old rule', () => {
  const config = { proof: null, internalNetworks: null };
  assert.equal(decide(config, '203.0.113.5', undefined, 'operator'), 'pass');
});

await test('internal networks alone do not ask for a proof', () => {
  const config = { proof: null, internalNetworks: ['loopback'] };
  assert.equal(decide(config, '203.0.113.5', undefined), 'pass');
  assert.equal(decide(config, '127.0.0.1', undefined, 'operator'), 'pass');
  assert.equal(decide(config, '::1', undefined, 'operator'), 'pass');
  assert.equal(decide(config, '203.0.113.5', undefined, 'operator'), 'hide');
});

await test('the networks take addresses, ranges and names', () => {
  assert.deepEqual(readInternalNetworks(undefined), {
    ok: true,
    networks: null,
  });
  assert.deepEqual(readInternalNetworks(' , '), { ok: true, networks: null });
  assert.deepEqual(readInternalNetworks('fd00::/8, 10.0.0.1,uniquelocal'), {
    ok: true,
    networks: ['fd00::/8', '10.0.0.1', 'uniquelocal'],
  });
  for (const bad of [
    '10.0.0.0/33',
    'fd00::/129',
    'example.test',
    '10.0.0.0/08',
  ])
    assert.equal(readInternalNetworks(bad).ok, false, bad);
  assert.equal(readInternalNetworks('10.0.0.1,10.0.0.1').ok, false);
});

await test('the proof needs a header and one or two good secrets', () => {
  const source = 'NOTESAPP_EDGE_PROOF_SECRETS';
  assert.deepEqual(readEdgeProof(undefined, undefined, source), {
    ok: true,
    proof: null,
  });
  assert.deepEqual(
    readEdgeProof('X-Edge-Proof', `${secret},${nextSecret}`, source),
    {
      ok: true,
      proof: { header: 'x-edge-proof', secrets: [secret, nextSecret] },
    },
  );
  assert.equal(readEdgeProof('x-edge-proof', undefined, source).ok, false);
  assert.equal(readEdgeProof(undefined, secret, source).ok, false);
  for (const header of [
    'host',
    'authorization',
    'x-',
    'x edge',
    `x-${'a'.repeat(63)}`,
  ])
    assert.equal(readEdgeProof(header, secret, source).ok, false, header);
  for (const value of [
    'short',
    `${secret} x`,
    `${secret},${secret}`,
    `${secret},${nextSecret},${'c'.repeat(40)}`,
  ])
    assert.equal(readEdgeProof('x-edge-proof', value, source).ok, false, value);
});
