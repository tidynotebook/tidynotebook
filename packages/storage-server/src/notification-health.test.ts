import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { NotificationHealth, Role } from '@tidynotebook/core';
import {
  actorOf,
  addMember,
  signUp,
  type TestAccount,
} from '../testing/accounts.ts';
import { valueOf, writeTask } from '../testing/content.ts';
import { openTestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { openWorkspaceStore } from './workspace-store/index.ts';

type Database = Awaited<ReturnType<typeof openTestDatabase>>;

/** Plans one reminder that is due now, and gives the ID of its schedule. */
async function planReminder(
  { admin }: Database,
  store: ReturnType<typeof openWorkspaceStore>,
  person: TestAccount,
  workspaceId = person.workspaceId,
  role: Role = 'owner',
): Promise<string> {
  const { accountId } = person;
  const [taskId, occurrenceId, reminderId] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  valueOf(
    await writeTask(
      store,
      actorOf(person, workspaceId, role),
      workspaceId,
      taskId,
      {
        kind: 'create',
        task: {
          id: taskId,
          occurrenceId,
          title: 'T',
          position: 'a',
          assigneeId: accountId,
          reminders: [
            {
              id: reminderId,
              kind: 'absolute',
              date: '2030-01-01',
              time: '08:00',
              spent: false,
              occurrenceId,
            },
          ],
        },
      },
    ),
  );
  // The write itself plans the reminder of a person with a time zone.
  const { rows } = await admin.query<{ id: string }>(
    `insert into reminder_schedule
       (workspace_id, id, task_id, reminder_id, occurrence_id, recipient_id,
        instant, generation, preference_version, state)
     values ($1, gen_random_uuid(), $2, $3, $4, $5, now(), 1, 1, 'planned')
     on conflict (workspace_id, task_id, reminder_id, occurrence_id)
       do update set instant = excluded.instant, state = excluded.state
     returning id`,
    [workspaceId, taskId, reminderId, occurrenceId, accountId],
  );
  const scheduleId = rows[0]?.id;
  if (scheduleId === undefined) throw new Error('No reminder was planned.');
  return scheduleId;
}

async function addDevice(
  { admin }: Database,
  { accountId }: TestAccount,
): Promise<string> {
  const id = randomUUID();
  await admin.query(
    `insert into notification_channels
       (account_id, id, kind, name, public_config, sealed_config)
     values ($1, $2, 'webpush', 'device', '{}', 'sealed')`,
    [accountId, id],
  );
  return id;
}

async function readHealth({ admin }: Database) {
  const { rows } = await admin.query<{ health: NotificationHealth }>(
    'select notification_delivery_health() as health',
  );
  return rows[0]?.health;
}

void test('the receipt health counts the lost and late pushes of the last hour and their people', async () => {
  await using database = await openTestDatabase();
  const { admin, appUrl } = database;
  const people = [
    await signUp(database, 'one'),
    await signUp(database, 'two'),
  ] as const;
  const [one, two] = people;
  const store = openWorkspaceStore(appUrl, createDocumentService());

  const phones = new Map<TestAccount, string>();
  for (const person of people)
    phones.set(person, await addDevice(database, person));

  /** Sends one reminder to devices that confirmed a push before. */
  const push = async (
    person: TestAccount,
    minutesAgo: number,
    receiptAfterMinutes: number | null,
    devices: readonly (string | undefined)[] = [phones.get(person)],
  ) => {
    const { accountId, workspaceId } = person;
    const scheduleId = await planReminder(database, store, person);
    for (const device of devices)
      await admin.query(
        `insert into notification_deliveries
           (workspace_id, schedule_id, generation, channel_id, recipient_id,
            channel_revision, state, next_attempt, finished_at,
            provider_accepted_at, received_at, receipt_id, receipt_monitored)
         values ($1, $2, 1, $3, $4, 1, 'accepted', now(), now(),
                 now() - make_interval(mins => $5),
                 now() - make_interval(mins => $5) + make_interval(secs => $6::float8 * 60),
                 $7, true)`,
        [
          workspaceId,
          scheduleId,
          device,
          accountId,
          minutesAgo,
          receiptAfterMinutes,
          randomUUID(),
        ],
      );
    return scheduleId;
  };

  /** The pushes, gaps, late receipts and people, and then no push is left. */
  const count = async () => {
    const health = await readHealth(database);
    await admin.query('delete from notification_deliveries');
    return [
      health?.monitoredReceipts,
      health?.monitoredReceiptGaps,
      health?.lateReceipts,
      health?.receiptFailureRecipients,
    ];
  };

  assert.deepEqual(await count(), [0, 0, 0, 0]);

  await push(one, 20, null, [phones.get(one), await addDevice(database, one)]);
  assert.deepEqual(await count(), [2, 2, 0, 1], 'two devices of one person');

  for (const minutesAgo of [20, 30]) await push(one, minutesAgo, null);
  for (const minutesAgo of [20, 30, 40]) await push(two, minutesAgo, 10);
  assert.deepEqual(await count(), [5, 2, 3, 2], 'gaps and late receipts');

  for (const person of people)
    for (const hours of [20, 40]) await push(person, hours * 60, hours * 60);
  assert.deepEqual(await count(), [0, 0, 0, 0], 'devices that come back');

  await push(one, 20, 0);
  await push(one, 3, null);
  const completed = await push(two, 20, null);
  await admin.query(
    "update reminder_schedule set state = 'cancelled' where id = $1",
    [completed],
  );
  assert.deepEqual(await count(), [2, 0, 0, 0], 'a completed task');

  await push(one, 20, 4.9);
  assert.deepEqual(await count(), [1, 0, 0, 0], 'a receipt before 5 minutes');

  await push(one, 59, 10);
  await push(one, 61, 10);
  await push(one, 61, null);
  assert.deepEqual(await count(), [1, 0, 1, 1], 'pushes older than an hour');

  await push(one, 20, null);
  await push(one, 20, 10);
  await admin.query(
    'update notification_deliveries set receipt_monitored = false',
  );
  assert.deepEqual(await count(), [0, 0, 0, 0], 'a device with no receipt yet');

  await push(one, 20, null);
  await push(two, 20, null);
  await admin.query(
    'update notification_channels set enabled = false where id = $1',
    [phones.get(one)],
  );
  assert.deepEqual(await count(), [2, 1, 0, 1], 'a disabled channel');

  await store.close();
});

void test('a channel that does not exist any more has its own counts and is no failure of the server', async () => {
  await using database = await openTestDatabase();
  const { admin, appUrl } = database;
  const store = openWorkspaceStore(appUrl, createDocumentService());
  const people = [
    await signUp(database, 'one'),
    await signUp(database, 'two'),
    await signUp(database, 'three'),
  ] as const;
  const [one, two, three] = people;

  /** Sends one reminder to a new device, whose service gives this answer. */
  const answer = async (
    person: TestAccount,
    result: 'accepted' | 'gone' | 'refused',
    status: number | null,
  ) => {
    const token = randomUUID();
    const scheduleId = await planReminder(database, store, person);
    await admin.query(
      `with delivery as (
         insert into notification_deliveries
           (workspace_id, schedule_id, generation, channel_id, recipient_id,
            channel_revision, state, attempt, next_attempt, claim_token,
            claim_expiry)
         values ($1, $2, 1, $3, $4, 1, 'dispatching', 1, now(), $5,
                 now() + interval '1 minute')
         returning *
       )
       insert into notification_attempts
         (workspace_id, schedule_id, generation, channel_id, attempt,
          scheduled_at, started_at)
       select workspace_id, schedule_id, generation, channel_id, attempt,
         now(), now()
       from delivery`,
      [
        person.workspaceId,
        scheduleId,
        await addDevice(database, person),
        person.accountId,
        token,
      ],
    );
    await admin.query(
      'select record_delivery_result($1, $2, null, null, $3::integer)',
      [token, result, status],
    );
  };

  /** The failures, the people whose channel is gone, and all people. */
  const count = async () => {
    const health = await readHealth(database);
    await admin.query('delete from notification_deliveries');
    return [
      health?.failedAttempts,
      health?.deadLetters,
      health?.goneRecipients,
      health?.finishedRecipients,
    ];
  };

  for (const [result, status, expected] of [
    ['gone', 404, [0, 0, 1, 1]],
    ['gone', 410, [0, 0, 1, 1]],
    ['gone', 403, [1, 1, 0, 1]],
    ['gone', null, [1, 1, 0, 1]],
    ['refused', 401, [1, 1, 0, 1]],
    ['refused', 403, [1, 1, 0, 1]],
    ['refused', 404, [1, 1, 0, 1]],
  ] as const) {
    await answer(one, result, status);
    assert.deepEqual(await count(), expected, `${result} ${status}`);
  }

  for (const person of [one, one, two]) await answer(person, 'gone', 410);
  assert.deepEqual(await count(), [0, 0, 2, 2], 'two people');

  for (const person of [one, two]) await answer(person, 'gone', 404);
  for (const person of [one, three, three])
    await answer(person, 'accepted', 201);
  assert.deepEqual(await count(), [0, 0, 2, 3], 'one person with no fault');

  for (const person of [one, two]) await answer(person, 'gone', 404);
  await answer(three, 'accepted', 201);
  await admin.query(
    "update notification_deliveries set state = 'cancelled' where state = 'accepted'",
  );
  assert.deepEqual(await count(), [0, 0, 2, 2], 'a cancelled delivery');

  for (const confirmed of [false, true]) {
    await answer(one, 'accepted', 201);
    // The spent reminder of the task is in 2030, so its schedule was cancelled.
    await admin.query("update reminder_schedule set state = 'planned'");
    await admin.query(
      'update notification_deliveries set receipt_id = $1, receipt_retry_at = now()',
      [randomUUID()],
    );
    const { rows } = await admin.query<{ token: string }>(
      "select claim_deliveries(array['webpush'], true) as token",
    );
    const token = rows[0]?.token;
    await admin.query('select start_receipt_resend($1)', [token]);
    await admin.query(
      "select record_delivery_result($1, 'gone', null, null, 410)",
      [token],
    );
    if (confirmed)
      await admin.query(
        'update notification_deliveries set received_at = now()',
      );
    assert.deepEqual(
      await count(),
      [0, 0, confirmed ? 0 : 1, 1],
      `a second send that finds no channel, receipt ${confirmed}`,
    );
  }

  await answer(one, 'gone', 404);
  await admin.query(
    "update notification_deliveries set finished_at = now() - interval '61 minutes'",
  );
  assert.deepEqual(await count(), [0, 0, 0, 0], 'more than an hour ago');

  await store.close();
});

void test('a locked account gets no team reminders until its unlock', async () => {
  await using database = await openTestDatabase();
  const { admin, appUrl } = database;
  const store = openWorkspaceStore(appUrl, createDocumentService());
  const lead = await signUp(database, 'lead');
  const member = await signUp(database, 'member');
  await addMember(database, lead.workspaceId, member, 'editor');
  const device = await addDevice(database, member);
  await admin.query(
    `insert into account_preferences
       (account_id, time_zone, task_preference_version)
     values ($1, 'UTC', 1)
     on conflict (account_id) do update
       set time_zone = 'UTC', task_preference_version = 1`,
    [member.accountId],
  );

  const plan = async (workspaceId: string) => {
    const scheduleId = await planReminder(
      database,
      store,
      member,
      workspaceId,
      workspaceId === member.workspaceId ? 'owner' : 'editor',
    );
    await admin.query(
      `insert into notification_deliveries
         (workspace_id, schedule_id, generation, channel_id, recipient_id,
          channel_revision, state, next_attempt)
       values ($1, $2, 1, $3, $4, 1, 'pending', now())`,
      [workspaceId, scheduleId, device, member.accountId],
    );
  };
  /** Sends the waiting deliveries and gives the workspace of each message. */
  const send = async () => {
    const sent: string[] = [];
    for (;;) {
      const claimed = await admin.query<{ token: string | null }>(
        "select claim_deliveries(array['webpush']) as token",
      );
      const token = claimed.rows[0]?.token ?? null;
      if (token === null) return sent;
      const { rows } = await admin.query<{ url: string | null }>(
        "select begin_dispatch($1) #>> '{message,url}' as url",
        [token],
      );
      const url = rows[0]?.url;
      if (typeof url === 'string') sent.push(url.split('/')[2] ?? '');
    }
  };
  const stand = (standing: 'locked' | 'active') =>
    admin.query('update accounts set standing = $2 where id = $1', [
      member.accountId,
      standing,
    ]);

  await plan(lead.workspaceId);
  await plan(member.workspaceId);
  await stand('locked');
  assert.deepEqual(await send(), [member.workspaceId]);

  await stand('active');
  assert.deepEqual(await send(), [], 'no reminder of the time of the lock');
  await plan(lead.workspaceId);
  assert.deepEqual(await send(), [lead.workspaceId]);

  await store.close();
});
