import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { openNotificationWork } from '@notesapp/storage-server';
import {
  createDisposableDatabase,
  openSession,
  seedWorkspace,
} from './support/database.ts';

async function receiptFixture(t: TestContext) {
  const database = await createDisposableDatabase();
  const sql = await openSession(database.migrationUrl);
  const work = openNotificationWork(database.runtimeUrl, ['webpush']);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), work.close()]);
    } finally {
      await database.destroy();
    }
  });
  const owner = randomUUID(),
    space = randomUUID();
  await seedWorkspace(database, space, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    `insert into account_preferences(account_id,time_zone) values($1,'UTC')
    on conflict(account_id) do update set time_zone='UTC'`,
    [owner],
  );
  await sql.query(
    `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
    values($1,gen_random_uuid(),'webpush','Device','{}','sealed')`,
    [owner],
  );

  async function queue() {
    const task = randomUUID();
    await sql.query(
      `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,
      revision,field_revisions,due_date,due_time)
      values($1,$2,'Review',gen_random_uuid(),'a',$3,$3,1,'{}',(now() at time zone 'UTC')::date,
        to_char(now() at time zone 'UTC','HH24:MI'))`,
      [space, task, owner],
    );
    await sql.query(
      "insert into task_reminders(workspace_id,task_id,id,kind) values($1,$2,gen_random_uuid(),'automatic')",
      [space, task],
    );
    await sql.query(
      `insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields)
      values($1,$2,1,$3,'create','["due"]')`,
      [space, task, owner],
    );
    assert.equal(await work.planDueSchedules(), 1);
    return task;
  }
  async function claim() {
    const token = await work.claimDelivery();
    assert.ok(token);
    const dispatch = await work.beginDispatch(token);
    assert.ok(dispatch?.receiptId && dispatch.deliveryId);
    return {
      token,
      receipt: dispatch.receiptId,
      delivery: dispatch.deliveryId,
    };
  }
  const accept = (token: string) =>
    work.recordDeliveryResult(token, {
      kind: 'accepted',
      statusCode: 201,
      receiptExpected: true,
    });
  const advanceResend = () =>
    sql.query(
      'update notification_deliveries set receipt_retry_at=now() where receipt_retry_at is not null',
    );
  const ageAcceptance = (receipt: string) =>
    sql.query(
      `update notification_deliveries set provider_accepted_at=now()-interval '6 minutes',
      finished_at=now()-interval '6 minutes' where receipt_id=$1`,
      [receipt],
    );
  async function learnReceipts() {
    await queue();
    const first = await claim();
    await accept(first.token);
    await work.recordReceipt(first.receipt);
  }
  return {
    sql,
    work,
    queue,
    claim,
    accept,
    advanceResend,
    ageAcceptance,
    learnReceipts,
  };
}

await test('a resend recovers a dropped push on a subscription with an earlier receipt', async (t) => {
  const {
    sql,
    work,
    queue,
    claim,
    accept,
    advanceResend,
    ageAcceptance,
    learnReceipts,
  } = await receiptFixture(t);
  await learnReceipts();
  await queue();
  const first = await claim();
  await accept(first.token);
  await ageAcceptance(first.receipt);
  assert.equal((await work.health())?.monitoredReceiptGaps, 1);

  await advanceResend();
  const resend = await claim();
  assert.equal(resend.delivery, first.delivery);
  assert.equal(resend.receipt, first.receipt);
  await accept(resend.token);
  await work.recordReceipt(resend.receipt);
  const health = await work.health();
  assert.equal(health?.acceptedWithoutReceipt, 0);
  assert.equal(health?.monitoredReceipts, 1);
  assert.equal(health?.monitoredReceiptGaps, 0);
  assert.equal(health?.receiptResends, 1);
  assert.deepEqual(
    await sql.query(
      'select receipt_retry,outcome,status_code from notification_attempts where receipt_retry',
    ),
    [{ receipt_retry: true, outcome: 'accepted', status_code: 201 }],
  );
  await advanceResend();
  assert.equal(await work.claimDelivery(), null);
});

await test('a temporarily refused resend preserves the first handoff without scheduling a third send', async (t) => {
  const { sql, work, queue, claim, accept, advanceResend, learnReceipts } =
    await receiptFixture(t);
  await learnReceipts();
  await queue();
  const first = await claim();
  await accept(first.token);
  assert.equal(await work.claimDelivery(), null);
  assert.deepEqual(
    await sql.query(
      `select receipt_retry_at between now()+interval '119 seconds'
    and now()+interval '121 seconds' as waits from notification_deliveries where receipt_id=$1`,
      [first.receipt],
    ),
    [{ waits: true }],
  );
  await advanceResend();
  const resend = await claim();
  assert.equal(resend.delivery, first.delivery);
  assert.equal(resend.receipt, first.receipt);
  await work.recordDeliveryResult(resend.token, {
    kind: 'retry',
    statusCode: 503,
  });
  await advanceResend();
  assert.equal(await work.claimDelivery(), null);
  assert.equal((await work.health())?.receiptResends, 1);
  assert.deepEqual(
    await sql.query(
      `select state, outcome_reason, receipt_retry_at from notification_deliveries
    where receipt_id=$1`,
      [first.receipt],
    ),
    [
      {
        state: 'accepted',
        outcome_reason: 'receipt_resend_failed',
        receipt_retry_at: null,
      },
    ],
  );
  assert.deepEqual(
    await sql.query(
      'select receipt_retry,outcome,status_code from notification_attempts where receipt_retry',
    ),
    [{ receipt_retry: true, outcome: 'retry', status_code: 503 }],
  );
});

await test('legacy handoffs, a receipt before resend, and the catch-up limit prevent another send', async (t) => {
  const {
    sql,
    work,
    queue,
    claim,
    accept,
    advanceResend,
    ageAcceptance,
    learnReceipts,
  } = await receiptFixture(t);
  await queue();
  const unknown = await claim();
  await accept(unknown.token);
  await ageAcceptance(unknown.receipt);
  await advanceResend();
  assert.equal(await work.claimDelivery(), null);
  const health = await work.health();
  assert.equal(health?.acceptedWithoutReceipt, 1);
  assert.equal(health?.monitoredReceipts, 0);
  assert.equal(health?.monitoredReceiptGaps, 0);

  await learnReceipts();
  await queue();
  const legacy = await claim();
  await work.recordDeliveryResult(legacy.token, {
    kind: 'accepted',
    statusCode: 201,
  });
  await advanceResend();
  assert.equal(await work.claimDelivery(), null);

  await queue();
  const confirmed = await claim();
  await accept(confirmed.token);
  await advanceResend();
  const claimed = await work.claimDelivery();
  assert.ok(claimed);
  await work.recordReceipt(confirmed.receipt);
  assert.equal(await work.beginDispatch(claimed), null);

  const nearExpiry = await queue();
  const expiry = await claim();
  await sql.query(
    "update reminder_schedule set instant=now()-interval '11 hours 59 minutes' where task_id=$1",
    [nearExpiry],
  );
  await accept(expiry.token);
  await advanceResend();
  assert.equal(await work.claimDelivery(), null);
  assert.equal((await work.health())?.receiptResends, 0);
});
