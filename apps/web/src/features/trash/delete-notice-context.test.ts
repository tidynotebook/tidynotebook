import assert from 'node:assert/strict';
import test from 'node:test';
import { noticeWithout } from './delete-notice-context.ts';

await test('a note that came back leaves the notice of its deletion', () => {
  const plan = { fileId: 'plan', name: 'Plan' };
  const trip = { fileId: 'trip', name: 'Trip' };
  const notice = { workspaceId: 'area', items: [plan, trip] };
  const left = noticeWithout(notice, 'plan');
  assert.deepEqual(left, { workspaceId: 'area', items: [trip] });
  assert.equal(noticeWithout(left, 'trip'), null);
  assert.equal(noticeWithout(notice, 'other'), notice);
  assert.equal(noticeWithout(null, 'plan'), null);
});
