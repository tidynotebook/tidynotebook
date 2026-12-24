import assert from 'node:assert/strict';
import test from 'node:test';
import { administratorPlan, hostedAccountBody } from './hosted-plan-label.ts';

const url = 'https://help.example.com/';
const locked = {
  standing: 'locked',
  removalAt: null,
  trialState: 'none',
  revision: 4,
} as const;
const lockOf = (
  controls: Parameters<typeof hostedAccountBody>[0],
  plan: unknown = null,
) => hostedAccountBody(controls, plan, url)['supportLock'];

await test('a lock that billing did not make names support', () => {
  assert.deepEqual(lockOf(locked), { url });
  assert.deepEqual(hostedAccountBody(locked, null, null), {
    hostedPlan: { id: 'unavailable', canUpgrade: false },
    supportLock: { url: null },
  });
});

await test('a person who can pay to unlock the account never reads support', () => {
  const ended = { id: 'standard', state: 'ended', actions: ['billing'] };
  assert.equal(lockOf(locked, ended), undefined);
  assert.equal(
    lockOf({ ...locked, removalAt: '2026-11-04T00:00:00.000Z' }),
    undefined,
  );
  assert.equal(lockOf({ ...locked, trialState: 'expired' }), undefined);
  assert.equal(lockOf({ ...locked, revision: 1 }), undefined);
  assert.equal(lockOf({ ...locked, standing: 'active' }), undefined);
});

await test('the label names the plan and its upgrade', () => {
  const active = { ...locked, standing: 'active' } as const;
  assert.deepEqual(
    hostedAccountBody(active, { id: 'free', actions: ['upgrade'] }, url),
    { hostedPlan: { id: 'free', canUpgrade: true } },
  );
  assert.deepEqual(hostedAccountBody(active, administratorPlan, url), {
    hostedPlan: { id: 'manual', canUpgrade: false },
  });
});
