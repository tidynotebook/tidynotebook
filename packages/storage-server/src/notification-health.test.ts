import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { NotificationHealth } from '@tidynotebook/core';
import { actorOf, signUp, type TestAccount } from '../testing/accounts.ts';
import { valueOf, writeTask } from '../testing/content.ts';
import { openTestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { openWorkspaceStore } from './workspace-store/index.ts';

void test('the receipt health counts the lost and late pushes of the last hour and their people', async () => {
  await using database = await openTestDatabase();
  const { admin, appUrl } = database;
  const people = [
    await signUp(database, 'one'),
    await signUp(database, 'two'),
  ] as const;
  const [one, two] = people;
  const store = openWorkspaceStore(appUrl, createDocumentService());

  const addDevice = async ({ accountId }: TestAccount) => {
    const id = randomUUID();
    await admin.query(
      `insert into notification_channels
         (account_id, id, kind, name, public_config, sealed_config)
       values ($1, $2, 'webpush', 'device', '{}', 'sealed')`,
      [accountId, id],
    );
    return id;
  };
  const phones = new Map<TestAccount, string>();
  for (const person of people) phones.set(person, await addDevice(person));

  /** Sends one reminder to devices that confirmed a push before. */
  const push = async (
    person: TestAccount,
    minutesAgo: number,
    receiptAfterMinutes: number | null,
    devices: readonly (string | undefined)[] = [phones.get(person)],
  ) => {
    const { accountId, workspaceId } = person;
    const [taskId, occurrenceId, reminderId, scheduleId] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    valueOf(
      await writeTask(
        store,
        actorOf(person, workspaceId, 'owner'),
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
    await admin.query(
      `insert into reminder_schedule
         (workspace_id, id, task_id, reminder_id, occurrence_id, recipient_id,
          instant, generation, preference_version, state)
       values ($1, $2, $3, $4, $5, $6, now(), 1, 1, 'planned')`,
      [workspaceId, scheduleId, taskId, reminderId, occurrenceId, accountId],
    );
    for (const device of devices)
      await admin.query(
        `insert into notification_deliveries
           (workspace_id, schedule_id, generation, channel_id, recipient_id,
            channel_revision, state, next_attempt, finished_at,
            provider_accepted_at, received_at, receipt_id, receipt_monitored)
         values ($1, $2, 1, $3, $4, 1, 'accepted', now(), now(),
                 now() - make_interval(mins => $5),
                 now() - make_interval(mins => $5) + make_interval(mins => $6),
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
    const { rows } = await admin.query<{ health: NotificationHealth }>(
      'select notification_delivery_health() as health',
    );
    await admin.query('delete from notification_deliveries');
    const health = rows[0]?.health;
    return [
      health?.monitoredReceipts,
      health?.monitoredReceiptGaps,
      health?.lateReceipts,
      health?.receiptFailureRecipients,
    ];
  };

  assert.deepEqual(await count(), [0, 0, 0, 0]);

  await push(one, 20, null, [phones.get(one), await addDevice(one)]);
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

  await store.close();
});
