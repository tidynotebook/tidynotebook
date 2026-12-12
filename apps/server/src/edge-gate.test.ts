import assert from 'node:assert/strict';
import test from 'node:test';
import type { IncomingMessage } from 'node:http';
import {
  createEdgeGate,
  readEdgeProof,
  removeEdgeProof,
  type EdgeGateConfig,
  type GateOperation,
  type GateRequest,
} from './edge-gate.ts';

const secret = 'a'.repeat(40);
const nextSecret = 'b'.repeat(40);
const proof = { secrets: [secret] };

function decide(
  config: EdgeGateConfig,
  presented: string | readonly string[] | undefined,
  operation: GateOperation = 'other',
  listener: GateRequest['listener'] = 'public',
  delegated = false,
) {
  return createEdgeGate(config)({
    listener,
    proof: presented,
    operation,
    delegated,
  }).action;
}

function trusts(
  config: EdgeGateConfig,
  presented: string | undefined,
  operation: GateOperation,
  listener: GateRequest['listener'] = 'public',
) {
  return createEdgeGate(config)({
    listener,
    proof: presented,
    operation,
    delegated: false,
  }).trusted;
}

await test('a request through the edge with the secret passes', () => {
  const config = { proof, operatorListener: false };
  assert.equal(decide(config, secret), 'pass');
});

await test('a request without the secret or with a wrong one is refused', () => {
  const config = { proof, operatorListener: false };
  assert.equal(decide(config, undefined), 'refuse');
  assert.equal(decide(config, `${secret}x`), 'refuse');
  assert.equal(decide(config, ''), 'refuse');
  // A repeated header is never a proof.
  assert.equal(decide(config, [secret, secret]), 'refuse');
});

await test('both secrets pass while one replaces the other', () => {
  const config = {
    proof: { secrets: [secret, nextSecret] },
    operatorListener: false,
  };
  assert.equal(decide(config, secret), 'pass');
  assert.equal(decide(config, nextSecret), 'pass');
});

await test('a probe passes without the secret on each listener', () => {
  const config = { proof, operatorListener: true };
  assert.equal(decide(config, undefined, 'probe'), 'pass');
  assert.equal(decide(config, undefined, 'probe', 'operator'), 'pass');
});

await test('the operator API answers only on its own listener', () => {
  const config = { proof, operatorListener: true };
  assert.equal(decide(config, undefined, 'operator', 'operator'), 'pass');
  // The public listener hides it, with or without the proof.
  assert.equal(decide(config, undefined, 'operator'), 'hide');
  assert.equal(decide(config, secret, 'operator'), 'hide');
});

await test('the operator listener serves no other operation', () => {
  for (const config of [
    { proof, operatorListener: true },
    { proof: null, operatorListener: true },
  ]) {
    assert.equal(decide(config, undefined, 'other', 'operator'), 'hide');
    assert.equal(decide(config, secret, 'other', 'operator'), 'hide');
  }
});

await test('with no operator listener the operator API keeps its old rule', () => {
  assert.equal(
    decide({ proof: null, operatorListener: false }, undefined, 'operator'),
    'pass',
  );
  assert.equal(
    decide({ proof, operatorListener: false }, secret, 'operator'),
    'pass',
  );
  assert.equal(
    decide({ proof, operatorListener: false }, undefined, 'operator'),
    'refuse',
  );
});

await test('an operator listener alone asks for no proof', () => {
  const config = { proof: null, operatorListener: true };
  assert.equal(decide(config, undefined), 'pass');
});

await test('the proof needs one or two good secrets', () => {
  const source = 'TIDYNOTEBOOK_EDGE_PROOF_SECRETS';
  assert.deepEqual(readEdgeProof(undefined, source), { ok: true, proof: null });
  assert.deepEqual(readEdgeProof(`${secret},${nextSecret}`, source), {
    ok: true,
    proof: { secrets: [secret, nextSecret] },
  });
  for (const value of [
    'short',
    `${secret} x`,
    `${secret},${secret}`,
    `${secret},${nextSecret},${'c'.repeat(40)}`,
  ])
    assert.equal(readEdgeProof(value, source).ok, false, value);
});

await test('a probe without the proof passes but is not trusted', () => {
  const config = { proof, operatorListener: true };
  assert.equal(trusts(config, undefined, 'probe'), false);
  assert.equal(trusts(config, secret, 'probe'), true);
  assert.equal(trusts(config, undefined, 'probe', 'operator'), true);
  assert.equal(
    trusts({ proof: null, operatorListener: true }, undefined, 'probe'),
    true,
  );
});

await test('a tool call passes without the proof but never reaches the operator API', () => {
  for (const config of [
    { proof, operatorListener: true },
    { proof, operatorListener: false },
  ]) {
    assert.equal(decide(config, undefined, 'other', 'public', true), 'pass');
    assert.equal(decide(config, undefined, 'operator', 'public', true), 'hide');
    assert.equal(decide(config, secret, 'operator', 'public', true), 'hide');
  }
});

await test('every copy of the proof leaves the request', () => {
  const headers: Record<string, unknown> = {
    'x-edge-proof': secret,
    host: 'notes.example.test',
  };
  const raw = {
    headers: { 'x-edge-proof': secret, host: 'notes.example.test' },
    rawHeaders: [
      'Host',
      'notes.example.test',
      'X-Edge-Proof',
      secret,
      'x-edge-proof',
      nextSecret,
      'Accept',
      '*/*',
    ],
  };
  const request: Pick<IncomingMessage, 'headers' | 'rawHeaders'> = raw;
  removeEdgeProof(headers, request);
  assert.deepEqual(headers, { host: 'notes.example.test' });
  assert.deepEqual(raw.headers, { host: 'notes.example.test' });
  assert.deepEqual(raw.rawHeaders, [
    'Host',
    'notes.example.test',
    'Accept',
    '*/*',
  ]);
});
