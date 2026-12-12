import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { Dispatch } from '@tidynotebook/core';
import test, { type TestContext } from 'node:test';
import {
  notificationWorkerUrl,
  openNotificationWork,
} from '@tidynotebook/storage-server';
import {
  createDisposableDatabase,
  openSession,
  seedWorkspace,
} from './support/database.ts';

async function receiptFixture(t: TestContext) {
  const database = await createDisposableDatabase();
  const sql = await openSession(database.migrationUrl);
  const work = openNotificationWork(database.runtimeUrl, ['webpush']);
  const legacy = await openSession(notificationWorkerUrl(database.runtimeUrl));
  t.after(async () => {
    try {
      await Promise.all([sql.close(), work.close(), legacy.close()]);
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

  async function queue(kind: 'automatic' | 'absolute' = 'automatic') {
    const task = randomUUID();
    await sql.query(
      `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,
      revision,field_revisions,due_date,due_time)
      values($1,$2,'Review',gen_random_uuid(),'a',$3,$3,1,'{}',(now() at time zone 'UTC')::date,
        to_char(now() at time zone 'UTC','HH24:MI'))`,
      [space, task, owner],
    );
    await sql.query(
      `insert into task_reminders(workspace_id,task_id,id,kind,local_date,local_time,occurrence_id)
      select workspace_id,id,gen_random_uuid(),$3,case when $3='absolute' then due_date end,
        case when $3='absolute' then due_time end,case when $3='absolute' then occurrence_id end
      from tasks where workspace_id=$1 and id=$2`,
      [space, task, kind],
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
      tag: dispatch.message.tag,
      receiptResend: dispatch.receiptResend,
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
  const ageAcceptance = (receipt: string, minutes = 6) =>
    sql.query(
      `update notification_deliveries set provider_accepted_at=now()-make_interval(mins => $2),
      finished_at=now()-make_interval(mins => $2) where receipt_id=$1`,
      [receipt, minutes],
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
    legacy,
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
    legacy,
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
  assert.deepEqual(
    await sql.query(
      `select receipt_retry_at between provider_accepted_at+interval '119 seconds'
        and provider_accepted_at+interval '120 seconds' as due_in_two_minutes
      from notification_deliveries where receipt_id=$1`,
      [first.receipt],
    ),
    [{ due_in_two_minutes: true }],
  );
  assert.equal(await work.claimDelivery(), null);
  await ageAcceptance(first.receipt);
  assert.equal((await work.health())?.monitoredReceiptGaps, 1);
  assert.equal((await work.health())?.lateReceipts, 0);

  await advanceResend();
  assert.deepEqual(
    await legacy.query(`select public.claim_deliveries(array['webpush']) as typed,
    public.claim_deliveries() as untyped`),
    [{ typed: null, untyped: null }],
  );
  const interrupted = await claim();
  assert.equal(interrupted.receiptResend, true);
  assert.equal((await work.health())?.receiptResends, 0);
  await sql.query(
    "update notification_deliveries set claim_expiry=now()-interval '1 second' where receipt_id=$1",
    [first.receipt],
  );
  await work.planDueSchedules();
  assert.equal(await work.startReceiptResend(interrupted.token), false);
  const resend = await claim();
  assert.equal(resend.delivery, first.delivery);
  assert.equal(resend.receipt, first.receipt);
  assert.equal(await work.startReceiptResend(resend.token), true);
  assert.equal(await work.startReceiptResend(resend.token), false);
  await accept(resend.token);
  await work.recordReceipt(resend.receipt);
  const health = await work.health();
  assert.equal(health?.acceptedWithoutReceipt, 0);
  assert.equal(health?.unknownReceiptGaps, 0);
  assert.equal(health?.monitoredReceipts, 1);
  assert.equal(health?.monitoredReceiptGaps, 0);
  assert.equal(health?.lateReceipts, 1);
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

await test('a late first receipt is counted from arrival even after the handoff leaves the sample', async (t) => {
  const { sql, work, queue, claim, accept, ageAcceptance } =
    await receiptFixture(t);
  await queue();
  const { token, receipt } = await claim();
  await accept(token);
  await ageAcceptance(receipt, 120);
  assert.equal((await work.health())?.lateReceipts, 0);

  await work.recordReceipt(receipt);
  const health = await work.health();
  assert.equal(health?.monitoredReceipts, 0);
  assert.equal(health?.monitoredReceiptGaps, 0);
  assert.equal(health?.lateReceipts, 1);

  await sql.query(
    "update notification_deliveries set received_at=now()-interval '1 hour 1 second' where receipt_id=$1",
    [receipt],
  );
  assert.equal((await work.health())?.lateReceipts, 0);
});

await test('superseded reminders and disabled channels do not count as missing receipts', async (t) => {
  const { sql, work, queue, claim, accept, ageAcceptance, learnReceipts } =
    await receiptFixture(t);
  await learnReceipts();
  const task = await queue();
  const superseded = await claim();
  await accept(superseded.token);
  await ageAcceptance(superseded.receipt);
  assert.equal((await work.health())?.monitoredReceiptGaps, 1);

  await sql.query('update tasks set due_date=due_date+1 where id=$1', [task]);
  await sql.query(
    `insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields)
    select workspace_id,id,2,created_by,'edit','["due"]' from tasks where id=$1`,
    [task],
  );
  await work.recordReceipt(superseded.receipt);
  const supersededHealth = await work.health();
  assert.equal(supersededHealth?.acceptedWithoutReceipt, 1);
  assert.equal(supersededHealth?.unknownReceiptGaps, 0);
  assert.equal(supersededHealth?.monitoredReceiptGaps, 0);

  const anotherTask = await queue();
  const active = await claim();
  await accept(active.token);
  await ageAcceptance(active.receipt);
  assert.equal((await work.health())?.monitoredReceiptGaps, 1);
  await sql.query(
    `update notification_channels c set enabled=false
    from reminder_schedule s where s.task_id=$1 and c.account_id=s.recipient_id`,
    [anotherTask],
  );
  assert.equal((await work.health())?.acceptedWithoutReceipt, 2);
  assert.equal((await work.health())?.monitoredReceiptGaps, 0);
});

await test('an aborted pre-send returns the resend without counting an attempt', async (t) => {
  const { sql, work, queue, claim, accept, advanceResend, learnReceipts } =
    await receiptFixture(t);
  await learnReceipts();
  await queue();
  const first = await claim();
  await accept(first.token);
  await advanceResend();

  const interrupted = await claim();
  assert.equal(await work.startReceiptResend(interrupted.token), true);
  await work.cancelReceiptResend(interrupted.token);
  assert.equal((await work.health())?.receiptResends, 0);
  assert.deepEqual(
    await sql.query(
      'select count(*)::integer as count from notification_attempts where receipt_retry',
    ),
    [{ count: 0 }],
  );

  await advanceResend();
  const resend = await claim();
  await work.cancelReceiptResend(interrupted.token);
  assert.equal(await work.startReceiptResend(resend.token), true);
  await accept(resend.token);
  assert.equal((await work.health())?.receiptResends, 1);
});

await test('old and new workers keep the same browser tag when a lease expires', async (t) => {
  const { sql, legacy, queue, claim } = await receiptFixture(t);
  await queue();
  const [first] = await legacy.query<{ token: string }>(
    "select public.claim_deliveries(array['webpush']) as token",
  );
  assert.ok(first?.token);
  const [before] = await legacy.query<{ dispatch: Dispatch }>(
    'select public.begin_dispatch($1) as dispatch',
    [first.token],
  );
  assert.ok(before?.dispatch);
  await sql.query(
    "update notification_deliveries set claim_expiry=now()-interval '1 second' where claim_token=$1",
    [first.token],
  );
  const retry = await claim();
  assert.equal(retry.tag, before.dispatch.message.tag);
  assert.equal(
    retry.tag,
    createHash('sha256')
      .update(retry.delivery)
      .digest('base64url')
      .slice(0, 32),
  );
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
  assert.equal(await work.startReceiptResend(resend.token), true);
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

await test('a late receipt clears the dead letter and spends the absolute reminder once', async (t) => {
  const { sql, work, queue, claim } = await receiptFixture(t);
  const task = await queue('absolute');
  const { token, receipt } = await claim();
  await work.recordDeliveryResult(token, {
    kind: 'retry',
    statusCode: 503,
    afterSeconds: 43_200,
  });
  assert.equal((await work.health())?.deadLetters, 1);
  await work.recordReceipt(receipt);
  await work.recordReceipt(receipt);
  assert.equal((await work.health())?.deadLetters, 0);
  assert.deepEqual(
    await sql.query(
      `select state,outcome_reason,received_at is not null as confirmed
    from notification_deliveries where receipt_id=$1`,
      [receipt],
    ),
    [
      {
        state: 'accepted',
        outcome_reason: 'receipt_confirmed',
        confirmed: true,
      },
    ],
  );
  assert.deepEqual(
    await sql.query('select spent from task_reminders where task_id=$1', [
      task,
    ]),
    [{ spent: true }],
  );
  assert.deepEqual(
    await sql.query(
      `select count(*)::int as spent from task_events
    where task_id=$1 and command='spendReminder'`,
      [task],
    ),
    [{ spent: 1 }],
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
  assert.equal(health?.unknownReceiptGaps, 1);
  assert.equal(health?.monitoredReceipts, 0);
  assert.equal(health?.monitoredReceiptGaps, 0);
  assert.equal(health?.lateReceipts, 0);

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
