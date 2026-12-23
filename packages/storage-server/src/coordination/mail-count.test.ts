import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openTestDatabase, type TestDatabase } from '../../testing/database.ts';
import { openCoordination, type CoordinationHandle } from '../coordination.ts';

let database: TestDatabase;
let coordination: CoordinationHandle;

before(async () => {
  database = await openTestDatabase();
  coordination = openCoordination(database.appUrl);
});
after(async () => {
  await coordination.close();
  await database[Symbol.asyncDispose]();
});

void test('the counts follow the day and the month in UTC', async () => {
  assert.deepEqual(await coordination.mailSent(), { day: 0, month: 0 });
  assert.deepEqual(await coordination.countMail(), { day: 1, month: 1 });
  assert.deepEqual(await coordination.countMail(), { day: 2, month: 2 });
  // The last day of the month before does not count, and the first day of this
  // month does. On that first day, its own row holds both messages already.
  await database.admin.query(`
    with today as (select (now() at time zone 'UTC')::date as day)
    insert into mail_days (day, sent)
      select date_trunc('month', day)::date - 1, 500 from today
      union all
      select date_trunc('month', day)::date, 40 from today
    on conflict (day) do update set sent = mail_days.sent + 40`);
  const { rows } = await database.admin.query<{ first: boolean }>(
    `select extract(day from now() at time zone 'UTC') = 1 as first`,
  );
  const day = rows[0]?.first === true ? 42 : 2;
  assert.deepEqual(await coordination.mailSent(), { day, month: 42 });
  assert.deepEqual(await coordination.countMail(), {
    day: day + 1,
    month: 43,
  });
});

void test('an attempt that is given back leaves the count', async () => {
  const key = 'stranger-mail:person@notes.invalid';
  await coordination.countAttempt(key, 60_000);
  await coordination.countAttempt(key, 60_000);
  await coordination.giveBackAttempt(key);
  assert.equal((await coordination.readAttempt(key, 60_000)).current, 1);
  await coordination.giveBackAttempt(key);
  await coordination.giveBackAttempt(key);
  assert.equal((await coordination.readAttempt(key, 60_000)).current, 0);
});
