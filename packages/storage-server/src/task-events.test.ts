import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { actorOf, addMember, signUp } from '../testing/accounts.ts';
import { valueOf, writeTask } from '../testing/content.ts';
import { openTestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { openWorkspaceStore } from './workspace-store/index.ts';

void test('the functions of the schema owner add task events that no account sends', async () => {
  await using database = await openTestDatabase();
  const { admin, appUrl, workerUrl } = database;
  const owner = await signUp(database, 'owner');
  const member = await signUp(database, 'member');
  const { workspaceId } = owner;
  await addMember(database, workspaceId, member, 'editor');
  const channelId = randomUUID();
  await admin.query(
    `insert into notification_channels
       (account_id, id, kind, name, public_config, sealed_config)
     values ($1, $2, 'ntfy', 'phone', '{}', 'sealed')`,
    [member.accountId, channelId],
  );

  const store = openWorkspaceStore(appUrl, createDocumentService());
  /** Assigns a task to the member, with a reminder that is on its way. */
  const sendReminder = async () => {
    const [taskId, occurrenceId, reminderId, scheduleId, token, receipt] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    valueOf(
      await writeTask(
        store,
        actorOf(owner, workspaceId, 'owner'),
        workspaceId,
        taskId,
        {
          kind: 'create',
          task: {
            id: taskId,
            occurrenceId,
            title: 'T',
            position: 'a',
            assigneeId: member.accountId,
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
      [
        workspaceId,
        scheduleId,
        taskId,
        reminderId,
        occurrenceId,
        member.accountId,
      ],
    );
    await admin.query(
      `insert into notification_deliveries
         (workspace_id, schedule_id, generation, channel_id, recipient_id,
          channel_revision, state, next_attempt, claim_token, claim_expiry,
          receipt_id)
       values ($1, $2, 1, $3, $4, 1, 'dispatching', now(), $5,
               now() + interval '1 hour', $6)`,
      [workspaceId, scheduleId, channelId, member.accountId, token, receipt],
    );
    return { token, receipt };
  };

  const sent = await sendReminder();
  const received = await sendReminder();
  const sentBefore = await sendReminder();
  await store.close();

  const call = async (
    url: string,
    run: (client: pg.Client) => Promise<unknown>,
  ) => {
    const client = new pg.Client(url);
    await client.connect();
    try {
      await run(client);
    } finally {
      await client.end();
    }
  };
  await call(workerUrl, async (client) => {
    await client.query(
      "select record_delivery_result($1, 'accepted', null, null, 200, null, false)",
      [sent.token],
    );
    await client.query('select record_notification_receipt($1)', [
      received.receipt,
    ]);
  });
  const schemaOwner = await admin.connect();
  try {
    await schemaOwner.query('set role schema_owner');
    await schemaOwner.query(
      "select notesapp_record_delivery_result($1, 'accepted', null, null)",
      [sentBefore.token],
    );
  } finally {
    await schemaOwner.query('reset role');
    schemaOwner.release();
  }
  await call(appUrl, async (client) => {
    await client.query(
      `begin; select set_config('notesapp.account_id', ${pg.escapeLiteral(owner.accountId)}, true)`,
    );
    const { rows } = await client.query(
      'select notesapp_change_workspace_member($1, $2, null, false) as answer',
      [workspaceId, member.accountId],
    );
    assert.deepEqual(rows, [{ answer: 'ok' }]);
    await client.query('commit');
  });

  const { rows } = await admin.query(
    `select command, account_id, count(*)::int as events from task_events
      group by command, account_id order by command`,
  );
  assert.deepEqual(rows, [
    { command: 'create', account_id: owner.accountId, events: 3 },
    { command: 'spendReminder', account_id: member.accountId, events: 3 },
    { command: 'unassign', account_id: owner.accountId, events: 3 },
  ]);
});
