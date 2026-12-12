import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  createDocumentService,
  openNotificationWork,
  runMigrations,
} from '@tidynotebook/storage-server';
import {
  createDisposableDatabase,
  openSession,
  seedWorkspace,
  testIdentityPassword,
  testPassword,
} from './support/database.ts';
import { migrationsBefore } from './support/earlier-schema.ts';

type Database = Awaited<ReturnType<typeof createDisposableDatabase>>;

async function fixture(db: Database, devices: number) {
  const sql = await openSession(db.migrationUrl);
  const owner = randomUUID(),
    space = randomUUID();
  await seedWorkspace(db, space, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    `insert into account_preferences(account_id,time_zone,automatic_reminder_minutes) values($1,'UTC',0)
    on conflict(account_id) do update set time_zone='UTC',automatic_reminder_minutes=0`,
    [owner],
  );
  for (let device = 0; device < devices; device++)
    await sql.query(
      `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
      values($1,gen_random_uuid(),'webpush','Device','{}','sealed')`,
      [owner],
    );
  await sql.query(
    'update notification_channels set receipt_revision=revision where account_id=$1',
    [owner],
  );

  async function task(dueInMinutes = 0) {
    const id = randomUUID();
    await sql.query(
      `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,
      revision,field_revisions,due_date,due_time)
      values($1,$2,'Watch test',gen_random_uuid(),'a',$3,$3,1,'{}',
        ((now()+make_interval(mins => $4)) at time zone 'UTC')::date,
        to_char((now()+make_interval(mins => $4)) at time zone 'UTC','HH24:MI'))`,
      [space, id, owner, dueInMinutes],
    );
    return id;
  }
  async function remind(
    id: string,
    reminder: 'automatic' | 'relative' | 'absolute',
  ) {
    await sql.query(
      `insert into task_reminders(workspace_id,task_id,id,kind,minutes,local_date,local_time,occurrence_id)
      select workspace_id,id,gen_random_uuid(),$3,case when $3='relative' then 0 end,
        case when $3='absolute' then due_date end,case when $3='absolute' then due_time end,
        case when $3='absolute' then occurrence_id end
      from tasks where workspace_id=$1 and id=$2`,
      [space, id, reminder],
    );
  }
  const event = (id: string) =>
    sql.query(
      `with edited as (update tasks set revision=revision+1 where workspace_id=$1 and id=$2 returning revision)
      insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields)
      select $1,$2,revision,$3,'edit','["due"]' from edited`,
      [space, id, owner],
    );
  const openSchedules = (id: string) =>
    sql.query<{ kind: string; state: string }>(
      `select r.kind,s.state from reminder_schedule s
      join task_reminders r on (r.workspace_id,r.task_id,r.id)=(s.workspace_id,s.task_id,s.reminder_id)
      where s.task_id=$1 and s.state in ('pending','planned') order by r.kind`,
      [id],
    );
  return { sql, task, remind, event, openSchedules };
}

/** Each worker stands for one app replica. It sends until no work is left. */
async function sendAll(
  workers: readonly ReturnType<typeof openNotificationWork>[],
  confirm: boolean,
) {
  const sends: { channel: string; resend: boolean }[] = [];
  await Promise.all(
    workers.map(async (work) => {
      for (;;) {
        const token = await work.claimDelivery();
        if (!token) return;
        const dispatch = await work.beginDispatch(token);
        if (!dispatch) continue;
        if (dispatch.receiptResend && !(await work.startReceiptResend(token)))
          continue;
        assert.ok(dispatch.deliveryId && dispatch.receiptId);
        sends.push({
          channel: dispatch.deliveryId.split('_').at(-1) ?? '',
          resend: dispatch.receiptResend === true,
        });
        await work.recordDeliveryResult(token, {
          kind: 'accepted',
          statusCode: 201,
          receiptExpected: true,
        });
        if (confirm) await work.recordReceipt(dispatch.receiptId);
      }
    }),
  );
  return sends;
}

await test('reminders at one instant send one push to each device across replicas and resends', async (t) => {
  const db = await createDisposableDatabase();
  const replicas = [0, 1].map(() =>
    openNotificationWork(db.runtimeUrl, ['webpush']),
  );
  const { sql, task, remind, event, openSchedules } = await fixture(db, 2);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), ...replicas.map((work) => work.close())]);
    } finally {
      await db.destroy();
    }
  });

  const confirmed = await task();
  await remind(confirmed, 'automatic');
  await remind(confirmed, 'relative');
  await event(confirmed);
  assert.deepEqual(
    (await openSchedules(confirmed)).map((schedule) => schedule.state),
    ['pending'],
  );
  const planned = await Promise.all(
    replicas.map((work) => work.planDueSchedules()),
  );
  assert.equal(
    planned.reduce((a, b) => a + b),
    1,
  );
  const sends = await sendAll(replicas, true);
  assert.equal(sends.length, 2);
  assert.equal(new Set(sends.map((send) => send.channel)).size, 2);

  const unconfirmed = await task();
  await remind(unconfirmed, 'relative');
  await remind(unconfirmed, 'automatic');
  await remind(unconfirmed, 'absolute');
  await event(unconfirmed);
  assert.deepEqual(await openSchedules(unconfirmed), [
    { kind: 'absolute', state: 'pending' },
  ]);
  await Promise.all(replicas.map((work) => work.planDueSchedules()));
  const first = await sendAll(replicas, false);
  assert.deepEqual(
    first.map((send) => send.resend),
    [false, false],
  );
  await sql.query(
    'update notification_deliveries set receipt_retry_at=now() where receipt_retry_at is not null',
  );
  const resends = await sendAll(replicas, false);
  assert.equal(resends.length, 2);
  assert.ok(resends.every((send) => send.resend));
  assert.equal(new Set(resends.map((send) => send.channel)).size, 2);
  await sql.query(
    'update notification_deliveries set receipt_retry_at=now() where receipt_retry_at is not null',
  );
  assert.deepEqual(await sendAll(replicas, false), []);
});

await test('a new reminder at the instant of a sent reminder sends nothing more', async (t) => {
  const db = await createDisposableDatabase();
  const work = openNotificationWork(db.runtimeUrl, ['webpush']);
  const { sql, task, remind, event, openSchedules } = await fixture(db, 1);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), work.close()]);
    } finally {
      await db.destroy();
    }
  });
  const id = await task();
  await remind(id, 'relative');
  await event(id);
  assert.equal(await work.planDueSchedules(), 1);
  assert.equal((await sendAll([work], true)).length, 1);

  await remind(id, 'absolute');
  await event(id);
  assert.deepEqual(await openSchedules(id), [
    { kind: 'relative', state: 'planned' },
  ]);
  assert.equal(await work.planDueSchedules(), 0);
  assert.deepEqual(await sendAll([work], true), []);
});

await test('the upgrade keeps one open schedule for each instant of a task', async (t) => {
  const earlier = await migrationsBefore('0080_reminder_instant_once');
  t.after(() => earlier.remove());
  const db = await createDisposableDatabase({
    migrationsFolder: earlier.folder,
  });
  const { sql, task, remind, event, openSchedules } = await fixture(db, 1);
  t.after(async () => {
    try {
      await sql.close();
    } finally {
      await db.destroy();
    }
  });
  const duplicated = await task(10);
  await remind(duplicated, 'automatic');
  await remind(duplicated, 'relative');
  await event(duplicated);
  assert.equal((await openSchedules(duplicated)).length, 2);

  await runMigrations({
    databaseUrl: db.migrationUrl,
    documents: createDocumentService(),
    runtimePassword: testPassword(),
    authPassword: testIdentityPassword(),
  });
  assert.deepEqual(
    (await openSchedules(duplicated)).map((schedule) => schedule.state),
    ['pending'],
  );
  assert.deepEqual(
    await sql.query(
      `select has_function_privilege($1,'public.notesapp_compute_task_schedule(uuid,uuid,boolean,timestamptz)','EXECUTE') as runtime,
        has_function_privilege('notesapp_worker','public.notesapp_compute_task_schedule(uuid,uuid,boolean,timestamptz)','EXECUTE') as worker`,
      [decodeURIComponent(new URL(db.runtimeUrl).username)],
    ),
    [{ runtime: false, worker: false }],
  );
});
