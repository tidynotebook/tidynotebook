import assert from 'node:assert/strict';
import test from 'node:test';
import { floatingTimeAt, isTaskDue, resolveTaskTime } from './time.ts';
await test('a clock gap resolves to the first valid minute', () => {
  assert.equal(
    resolveTaskTime('2026-03-08', '02:45', 'America/New_York'),
    Date.parse('2026-03-08T07:00Z'),
  );
});
await test('a repeated minute uses its first instant', () => {
  assert.equal(
    resolveTaskTime('2026-11-01', '01:30', 'America/New_York'),
    Date.parse('2026-11-01T05:30Z'),
  );
});
await test('a floating date validates its day and optional time independently', () => {
  assert.ok(isTaskDue({ date: '2028-02-29' }));
  assert.equal(isTaskDue({ date: '2027-02-29' }), false);
  assert.equal(isTaskDue({ date: '2028-02-29', time: '24:01' }), false);
});
await test('more zones than the cache holds keep their own clocks', () => {
  const zones = Intl.supportedValuesOf('timeZone').slice(0, 80);
  const read = () =>
    zones.map((zone) => resolveTaskTime('2026-01-15', '12:00', zone));
  assert.deepEqual(read(), read());
  assert.equal(
    resolveTaskTime('2026-01-15', '12:00', 'Asia/Tokyo'),
    Date.parse('2026-01-15T03:00Z'),
  );
});
await test('the time of a zone follows the instant and never another zone', () => {
  const evening = Date.parse('2026-12-03T23:59:00Z');
  const utc = { date: '2026-12-03', time: '23:59' };
  const tokyo = { date: '2026-12-04', time: '08:59' };
  assert.deepEqual(floatingTimeAt(evening, 'UTC'), utc);
  assert.deepEqual(floatingTimeAt(evening, 'Asia/Tokyo'), tokyo);
  assert.deepEqual(floatingTimeAt(evening, 'UTC'), utc);
  assert.deepEqual(floatingTimeAt(evening + 60_000, 'UTC'), {
    date: '2026-12-04',
    time: '00:00',
  });
  resolveTaskTime('2026-01-15', '12:00', 'UTC');
  assert.deepEqual(floatingTimeAt(evening, 'UTC'), utc);
  assert.deepEqual(floatingTimeAt(evening, 'Asia/Tokyo'), tokyo);
});
