import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  floatingTimeAt,
  resolveTaskTime,
  type TaskWrite,
} from '@tidynotebook/core';
import {
  createDocumentService,
  notificationWorkerUrl,
  openIdentityStore,
  openNotificationWork,
  openWorkspaceStore,
  runMigrations,
  withCredentials,
} from '@tidynotebook/storage-server';
import {
  createDisposableDatabase,
  openSession,
  seedWorkspace,
  memberActor,
  testIdentityPassword,
  testPassword,
} from './support/database.ts';
import { migrationsBefore } from './support/earlier-schema.ts';

await test('the notification worker can only use the job, receipt and health operations', async (t) => {
  const database = await createDisposableDatabase();
  const worker = await openSession(notificationWorkerUrl(database.runtimeUrl));
  const app = await openSession(database.runtimeUrl);
  t.after(async () => {
    try {
      await Promise.all([app.close(), worker.close()]);
    } finally {
      await database.destroy();
    }
  });
  const grants = await worker.query<{
    name: string;
  }>(`select p.proname as name from pg_proc p
    join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.prorettype <> 'trigger'::regtype
    and not exists (select from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
    and has_function_privilege(current_user,p.oid,'EXECUTE')
    order by p.proname`);
  assert.deepEqual(
    grants.map((g) => g.name),
    [
      'begin_dispatch',
      'cancel_receipt_resend',
      'claim_deliveries',
      'claim_deliveries',
      'claim_deliveries',
      'compute_schedules',
      'notification_delivery_health',
      'plan_due_schedules',
      'record_delivery_result',
      'record_delivery_result',
      'record_delivery_result',
      'record_notification_receipt',
      'start_receipt_resend',
    ],
  );
  assert.deepEqual(
    await worker.query(
      "select parent.rolname from pg_roles parent where parent.rolname<>current_user and pg_has_role(current_user,parent.oid,'MEMBER')",
    ),
    [],
  );
  assert.deepEqual(
    await worker.query(
      'select rolinherit from pg_roles where rolname=current_user',
    ),
    [{ rolinherit: false }],
  );
  assert.deepEqual(
    await worker.query(`select target.rolname as role, m.admin_option, m.inherit_option, m.set_option
    from pg_auth_members m join pg_roles worker on worker.oid=m.roleid join pg_roles target on target.oid=m.member
    where worker.rolname=current_user`),
    [
      {
        role: decodeURIComponent(new URL(database.migrationUrl).username),
        admin_option: true,
        inherit_option: false,
        set_option: false,
      },
    ],
  );
  assert.deepEqual(
    await worker.query(
      "select nspname from pg_namespace where has_schema_privilege(current_user,oid,'CREATE')",
    ),
    [],
  );
  assert.deepEqual(
    await worker.query(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind='S' and n.nspname !~ '^pg_' and has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE')`),
    [],
  );
  assert.deepEqual(
    await worker.query<{ name: string }>(
      `select proname as name from pg_proc where pronamespace='public'::regnamespace
    and proname=any($1::name[]) and prosecdef and proconfig=ARRAY['search_path=pg_catalog, pg_temp'] order by proname`,
      [grants.map((g) => g.name)],
    ),
    grants,
  );
  const workerPassword = decodeURIComponent(
    new URL(notificationWorkerUrl(database.runtimeUrl)).password,
  );
  for (const url of [
    database.runtimeUrl,
    database.authUrl,
    database.migrationUrl,
  ]) {
    const otherRole = decodeURIComponent(new URL(url).username);
    await assert.rejects(
      openSession(withCredentials(url, otherRole, workerPassword)),
      { code: '28P01' },
    );
  }
  const tables =
    await worker.query(`select relname from pg_class c join pg_namespace s on s.oid=c.relnamespace
    where s.nspname !~ '^pg_' and s.nspname <> 'information_schema' and c.relkind in ('r','v','p','m','f') and has_table_privilege(current_user,c.oid,'select,insert,update,delete,truncate,references,trigger,maintain')`);
  assert.deepEqual(tables, []);
  assert.equal(
    (await worker.failure('select * from notification_channels')).code,
    '42501',
  );
  assert.equal((await worker.failure('set role notesapp_app')).code, '42501');
  assert.equal(
    (await app.failure('select public.compute_schedules()')).code,
    '42501',
  );
  assert.equal(
    (await app.failure('select * from notification_attempts')).code,
    '42501',
  );
});

await test('a reminder keeps its generation and its deliveries across device zones and task edits', async (t) => {
  const database = await createDisposableDatabase();
  const owner = randomUUID(),
    space = randomUUID(),
    task = randomUUID();
  const sql = await openSession(database.migrationUrl);
  const jobs = openNotificationWork(database.runtimeUrl, ['test']);
  const secondWorker = openNotificationWork(database.runtimeUrl, ['test']);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), jobs.close(), secondWorker.close()]);
    } finally {
      await database.destroy();
    }
  });
  await seedWorkspace(database, space, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    "insert into account_preferences(account_id,time_zone) values($1,'Asia/Tokyo') on conflict(account_id) do update set time_zone=excluded.time_zone",
    [owner],
  );
  await sql.query(
    `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions,due_date,due_time)
    values ($1,$2,'Book the room',gen_random_uuid(),'a',$3,$3,1,'{}',(now() at time zone 'Asia/Tokyo')::date,to_char(now() at time zone 'Asia/Tokyo','HH24:MI'))`,
    [space, task, owner],
  );
  await sql.query(
    "insert into task_reminders(workspace_id,task_id,id,kind) values($1,$2,gen_random_uuid(),'automatic')",
    [space, task],
  );
  let revision = 0;
  function event(field: string) {
    return sql.query(
      "insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields) values($1,$2,$3,$4,'edit',$5)",
      [space, task, ++revision, owner, JSON.stringify([field])],
    );
  }
  const schedule = () =>
    sql.query<{ generation: number; instant: Date; state: string }>(
      'select generation,instant,state from reminder_schedule',
    );
  await event('due');
  assert.equal(await jobs.computeSchedules(), 1);
  assert.equal(await jobs.computeSchedules(), 1);
  assert.equal(await jobs.computeSchedules(), 0);
  await sql.query(
    "insert into notification_channels(account_id,id,kind,name,public_config,sealed_config) values($1,gen_random_uuid(),'test','Device','{}','sealed')",
    [owner],
  );
  await sql.query('begin');
  try {
    await sql.query(
      'select account_id from account_preferences where account_id=$1 for update',
      [owner],
    );
    assert.equal(await jobs.planDueSchedules(), 0);
  } finally {
    await sql.query('rollback');
  }
  assert.equal(await jobs.planDueSchedules(), 1);
  const planned = await schedule();
  assert.equal(planned[0]?.state, 'planned');
  assert.equal(planned[0]?.generation, 1);
  const claims = await Promise.all([
    jobs.claimDelivery(),
    secondWorker.claimDelivery(),
  ]);
  assert.equal(claims.filter(Boolean).length, 1);
  const first = claims.find((token) => token !== null);
  assert.ok(first);
  await sql.query(
    "update account_preferences set time_zone='America/Los_Angeles' where account_id=$1",
    [owner],
  );
  assert.equal(await jobs.beginDispatch(first), null);
  assert.equal(await jobs.computeSchedules(), 1);
  await sql.query(
    "update notification_deliveries set next_attempt=now() where state='retry'",
  );
  const token = await jobs.claimDelivery();
  assert.ok(token);
  const dispatch = await jobs.beginDispatch(token);
  assert.equal(dispatch?.message.title, 'Book the room');
  assert.match(dispatch?.message.url ?? '', new RegExp(task + '$'));
  await jobs.recordDeliveryResult(token, { kind: 'accepted' });
  await sql.query(
    "update account_preferences set time_zone='Asia/Tokyo' where account_id=$1",
    [owner],
  );
  await jobs.computeSchedules();
  await sql.query("update tasks set title='Book the large room' where id=$1", [
    task,
  ]);
  await event('title');
  assert.deepEqual(await schedule(), planned);
  assert.equal(await jobs.planDueSchedules(), 0);
  assert.equal(await jobs.claimDelivery(), null);
  assert.deepEqual(
    await sql.query('select state,attempt from notification_deliveries'),
    [{ state: 'accepted', attempt: 1 }],
  );

  await sql.query('update tasks set due_date=due_date-1 where id=$1', [task]);
  await event('due');
  assert.equal((await schedule())[0]?.generation, 2);
  assert.equal(await jobs.planDueSchedules(), 0);
  assert.equal((await schedule())[0]?.state, 'stale');
});

await test('diagnostics and counter write failures cannot roll back an accepted delivery', async (t) => {
  const db = await createDisposableDatabase();
  const owner = randomUUID();
  const workspace = randomUUID();
  const task = randomUUID();
  const sql = await openSession(db.migrationUrl);
  const jobs = openNotificationWork(db.runtimeUrl, ['webpush']);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), jobs.close()]);
    } finally {
      await db.destroy();
    }
  });
  await seedWorkspace(db, workspace, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    "insert into account_preferences(account_id,time_zone) values($1,'UTC') on conflict(account_id) do update set time_zone='UTC'",
    [owner],
  );
  await sql.query(
    `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions,due_date,due_time)
    values ($1,$2,'Reminder',gen_random_uuid(),'a',$3,$3,1,'{}',(now() at time zone 'UTC')::date,to_char(now() at time zone 'UTC','HH24:MI'))`,
    [workspace, task, owner],
  );
  await sql.query(
    "insert into task_reminders(workspace_id,task_id,id,kind) values($1,$2,gen_random_uuid(),'automatic')",
    [workspace, task],
  );
  await sql.query(
    `insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields)
    values($1,$2,1,$3,'create','["due"]')`,
    [workspace, task, owner],
  );
  await sql.query(
    `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
    select $1,gen_random_uuid(),'webpush','Browser','{}','sealed' from generate_series(1,2)`,
    [owner],
  );
  await jobs.computeSchedules();
  assert.equal(await jobs.planDueSchedules(), 1);
  await sql.query(`create function refuse_attempt_update() returns trigger
    language plpgsql as $$ begin raise exception 'Diagnostics storage is full' using errcode = '53100'; end $$`);
  await sql.query(`create trigger refuse_attempt_update before update on notification_attempts
    for each row execute function refuse_attempt_update()`);
  await sql.query(
    'alter sequence notification_diagnostics_failures minvalue 0 maxvalue 1',
  );
  const failures = () =>
    sql.query(
      'select case when is_called then last_value else 0 end as failures from notification_diagnostics_failures',
    );

  assert.deepEqual(await failures(), [{ failures: '0' }]);
  for (const accepted of [1, 2]) {
    const token = await jobs.claimDelivery();
    assert.ok(token);
    assert.ok(await jobs.beginDispatch(token));
    await jobs.recordDeliveryResult(token, {
      kind: 'accepted',
      statusCode: 201,
    });
    assert.deepEqual(await failures(), [{ failures: '1' }]);
    assert.deepEqual(
      await sql.query(`select count(*)::int as accepted from notification_deliveries
        where state='accepted' and attempt=1 and claim_token is null`),
      [{ accepted }],
    );
  }

  assert.deepEqual(
    await sql.query(
      'select last_success is not null as accepted from notification_channels',
    ),
    [{ accepted: true }, { accepted: true }],
  );
  assert.deepEqual(
    await sql.query(
      'select finished_at,status_code from notification_attempts',
    ),
    [
      { finished_at: null, status_code: null },
      { finished_at: null, status_code: null },
    ],
  );
  assert.equal(await jobs.claimDelivery(), null);
});

await test('dispatch checks task and channel changes, expires claims, retries and spends an absolute reminder once', async (t) => {
  const database = await createDisposableDatabase();
  const owner = randomUUID(),
    workspace = randomUUID(),
    task = randomUUID(),
    channel = randomUUID(),
    occurrence = randomUUID();
  const sql = await openSession(database.migrationUrl);
  const jobs = openNotificationWork(database.runtimeUrl, ['test']);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), jobs.close()]);
    } finally {
      await database.destroy();
    }
  });
  await seedWorkspace(database, workspace, [
    { accountId: owner, role: 'owner' },
  ]);
  await sql.query(
    "insert into account_preferences(account_id,time_zone) values($1,'UTC') on conflict(account_id) do update set time_zone='UTC'",
    [owner],
  );
  await sql.query(
    `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions)
    values ($1,$2,'Private task',$3,'a',$4,$4,1,'{}')`,
    [workspace, task, occurrence, owner],
  );
  await sql.query(
    `insert into task_reminders(workspace_id,task_id,id,kind,local_date,local_time,occurrence_id)
    values($1,$2,gen_random_uuid(),'absolute',(now() at time zone 'UTC')::date,to_char(now() at time zone 'UTC','HH24:MI'),$3)`,
    [workspace, task, occurrence],
  );
  await jobs.computeSchedules();
  await sql.query(
    "insert into notification_channels(account_id,id,kind,name,public_config,sealed_config,show_task_name) values($1,$2,'test','Device','{}','sealed',false)",
    [owner, channel],
  );
  await jobs.planDueSchedules();
  async function claim() {
    const value = await jobs.claimDelivery();
    assert.ok(value);
    return value;
  }
  const original = await claim();
  const inbox = await jobs.beginDispatch(original);
  assert.ok(inbox?.deliveryId);
  assert.equal(inbox?.message.title, 'Reminder');
  assert.equal(inbox?.message.url, '/w/' + workspace + '/tasks/inbox/' + task);
  await sql.query(
    "update notification_deliveries set claim_expiry=now()-interval '1 second'",
  );
  const replacement = await claim();
  assert.deepEqual(
    await sql.query('select outcome,failure_kind from notification_attempts'),
    [{ outcome: 'uncertain', failure_kind: 'lease_expired' }],
  );
  await jobs.recordDeliveryResult(original, {
    kind: 'gone',
    reason: 'Expired',
  });
  assert.deepEqual(
    await sql.query('select enabled from notification_channels'),
    [{ enabled: true }],
  );
  await sql.query(
    `update tasks t set due_date=(s.instant at time zone 'UTC' - interval '1 minute')::date,
    due_time=to_char(s.instant at time zone 'UTC' - interval '1 minute','HH24:MI')
    from reminder_schedule s where s.workspace_id=t.workspace_id and s.task_id=t.id and t.id=$1`,
    [task],
  );
  const afterDeadline = await jobs.beginDispatch(replacement);
  assert.equal(afterDeadline?.deliveryId, inbox.deliveryId);
  assert.match(afterDeadline?.message.body ?? '', /^Overdue since /);
  await jobs.recordDeliveryResult(replacement, {
    kind: 'retry',
    afterSeconds: 75,
  });
  assert.deepEqual(
    await sql.query(
      "select state, next_attempt between now()+interval '70 seconds' and now()+interval '76 seconds' as waits from notification_deliveries",
    ),
    [{ state: 'retry', waits: true }],
  );
  await sql.query('update notification_deliveries set next_attempt=now()');
  const oldChannel = await claim();
  await jobs.beginDispatch(oldChannel);
  await sql.query(
    'update notification_channels set revision=revision+1 where id=$1',
    [channel],
  );
  await jobs.recordDeliveryResult(oldChannel, {
    kind: 'gone',
    reason: 'Old channel',
  });
  assert.deepEqual(
    await sql.query('select enabled from notification_channels'),
    [{ enabled: true }],
  );
  assert.equal(await jobs.claimDelivery(), null);
  assert.deepEqual(
    await sql.query('select state,outcome_reason from notification_deliveries'),
    [{ state: 'cancelled', outcome_reason: 'channel_changed' }],
  );

  const second = randomUUID();
  await sql.query(
    "insert into notification_channels(account_id,id,kind,name,public_config,sealed_config) values($1,$2,'test','Another device','{}','sealed')",
    [owner, second],
  );
  await sql.query("update reminder_schedule set state='pending'");
  await jobs.planDueSchedules();
  await sql.query(
    "update tasks set due_date=(now() at time zone 'UTC')::date+2 where id=$1",
    [task],
  );
  const current = await claim();
  const nextDispatch = await jobs.beginDispatch(current);
  assert.ok(nextDispatch?.deliveryId);
  assert.notEqual(nextDispatch.deliveryId, inbox.deliveryId);
  assert.equal(
    nextDispatch.message.url,
    '/w/' + workspace + '/tasks/upcoming/' + task,
  );
  await jobs.recordDeliveryResult(current, { kind: 'accepted' });
  assert.deepEqual(await sql.query('select spent from task_reminders'), [
    { spent: true },
  ]);
  assert.deepEqual(
    await sql.query(
      "select payload->'task'->'reminders'->0->'spent' as spent from sync_changes where entity_kind='task'",
    ),
    [{ spent: true }],
  );
  await sql.query(
    "update account_preferences set time_zone='Pacific/Auckland' where account_id=$1",
    [owner],
  );
  await jobs.computeSchedules();
  assert.equal(await jobs.planDueSchedules(), 0);
  assert.equal(await jobs.claimDelivery(), null);
});

await test('the schedule resolves local clock gaps and folds at the same minute as core', async (t) => {
  const db = await createDisposableDatabase();
  const sql = await openSession(db.migrationUrl);
  t.after(async () => {
    try {
      await sql.close();
    } finally {
      await db.destroy();
    }
  });
  for (const [date, time, zone] of [
    ['2026-03-08', '02:30', 'America/New_York'],
    ['2026-11-01', '01:30', 'America/New_York'],
    ['2026-10-04', '02:10', 'Australia/Lord_Howe'],
    ['2011-12-30', '12:34', 'Pacific/Apia'],
    ['2026-12-01', '15:30', 'Asia/Kathmandu'],
  ] as const) {
    const rows = await sql.query<{ instant: Date }>(
      'select public.notesapp_reminder_instant($1,$2,$3) as instant',
      [date, time, zone],
    );
    assert.equal(rows[0]?.instant.getTime(), resolveTaskTime(date, time, zone));
  }
});

await test('provider timeout and 5xx retry with jitter, while a permanent 4xx stays in the dead letter state', async (t) => {
  const db = await createDisposableDatabase();
  const sql = await openSession(db.migrationUrl);
  const work = openNotificationWork(db.runtimeUrl, ['webpush']);
  t.after(async () => {
    try {
      await Promise.all([work.close(), sql.close()]);
    } finally {
      await db.destroy();
    }
  });
  const space = randomUUID(),
    owner = randomUUID(),
    task = randomUUID();
  await seedWorkspace(db, space, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    `insert into account_preferences(account_id,time_zone)
    values($1,'UTC') on conflict(account_id) do update set time_zone='UTC'`,
    [owner],
  );
  await sql.query(
    `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions,due_date,due_time)
    values($1,$2,'Review',gen_random_uuid(),'a',$3,$3,1,'{}',(now() at time zone 'UTC')::date,
      to_char(now() at time zone 'UTC','HH24:MI'))`,
    [space, task, owner],
  );
  await sql.query(
    `insert into task_reminders(workspace_id,task_id,id,kind) values($1,$2,gen_random_uuid(),'automatic')`,
    [space, task],
  );
  await sql.query(
    `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
    values($1,gen_random_uuid(),'webpush','Device','{}','sealed')`,
    [owner],
  );
  await work.computeSchedules();
  assert.equal(await work.planDueSchedules(), 1);

  async function nextDelivery() {
    const token = await work.claimDelivery();
    assert.ok(token);
    const dispatch = await work.beginDispatch(token);
    assert.ok(dispatch?.receiptId);
    return { token, id: dispatch.deliveryId, receipt: dispatch.receiptId };
  }
  function range(min: number, max: number) {
    return sql.query(
      `select state,next_attempt between now()+make_interval(secs=>$1)
      and now()+make_interval(secs=>$2) as waits from notification_deliveries`,
      [min, max],
    );
  }
  const first = await nextDelivery();
  await work.recordDeliveryResult(first.token, {
    kind: 'retry',
    failure: 'timeout',
  });
  assert.deepEqual(await range(14, 31), [{ state: 'retry', waits: true }]);
  assert.equal(await work.claimDelivery(), null);
  await sql.query('update notification_deliveries set next_attempt=now()');
  const second = await nextDelivery();
  assert.equal(second.id, first.id);
  assert.equal(second.receipt, first.receipt);
  await work.recordDeliveryResult(second.token, {
    kind: 'retry',
    statusCode: 503,
  });
  assert.deepEqual(await range(29, 61), [{ state: 'retry', waits: true }]);
  await sql.query('update notification_deliveries set next_attempt=now()');
  const third = await nextDelivery();
  await work.recordDeliveryResult(third.token, {
    kind: 'refused',
    statusCode: 400,
    reason: 'Refused.',
  });
  assert.deepEqual(
    await sql.query('select state,outcome_reason from notification_deliveries'),
    [{ state: 'dead_letter', outcome_reason: 'provider_refused' }],
  );
  await work.planDueSchedules();
  assert.equal(await work.claimDelivery(), null);
  assert.equal((await work.health())?.deadLetters, 1);
  assert.deepEqual(
    await sql.query(
      'select outcome,status_code,failure_kind from notification_attempts order by attempt',
    ),
    [
      { outcome: 'retry', status_code: null, failure_kind: 'timeout' },
      { outcome: 'retry', status_code: 503, failure_kind: null },
      { outcome: 'refused', status_code: 400, failure_kind: null },
    ],
  );
});

await test('an upgrade preserves an in-flight claim and a queued delivery', async (t) => {
  const earlier = await migrationsBefore('0066_durable_reminder_delivery');
  t.after(() => earlier.remove());
  const db = await createDisposableDatabase({
    migrationsFolder: earlier.folder,
  });
  const sql = await openSession(db.migrationUrl);
  const legacy = await openSession(notificationWorkerUrl(db.runtimeUrl));
  const work = openNotificationWork(db.runtimeUrl, ['webpush']);
  t.after(async () => {
    try {
      await Promise.all([work.close(), legacy.close(), sql.close()]);
    } finally {
      await db.destroy();
    }
  });
  const owner = randomUUID(),
    space = randomUUID(),
    task = randomUUID();
  await seedWorkspace(db, space, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    `insert into account_preferences(account_id,time_zone) values($1,'UTC')
    on conflict(account_id) do update set time_zone='UTC'`,
    [owner],
  );
  await sql.query(
    `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,
    revision,field_revisions,due_date,due_time)
    values($1,$2,'Review',gen_random_uuid(),'a',$3,$3,1,'{}',(now() at time zone 'UTC')::date,
      to_char(now() at time zone 'UTC','HH24:MI'))`,
    [space, task, owner],
  );
  await sql.query(
    `insert into task_reminders(workspace_id,task_id,id,kind) values($1,$2,gen_random_uuid(),'automatic')`,
    [space, task],
  );
  await sql.query(
    `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
    values($1,gen_random_uuid(),'webpush','Browser','{}','sealed'),($1,gen_random_uuid(),'ntfy','Phone','{}','sealed')`,
    [owner],
  );
  await legacy.query('select public.compute_schedules()');
  await legacy.query('select public.plan_due_schedules()');
  const [first] = await legacy.query<{ token: string }>(
    "select public.claim_deliveries(array['ntfy']) as token",
  );
  assert.ok(first?.token);
  await legacy.query('select public.begin_dispatch($1)', [first.token]);
  const [oldBrowser] = await legacy.query<{ token: string }>(
    "select public.claim_deliveries(array['webpush']) as token",
  );
  assert.ok(oldBrowser?.token);
  const [oldDispatch] = await legacy.query<{
    dispatch: { message: { tag: string } };
  }>('select public.begin_dispatch($1) as dispatch', [oldBrowser.token]);
  assert.ok(oldDispatch?.dispatch);

  await runMigrations({
    databaseUrl: db.migrationUrl,
    documents: createDocumentService(),
    runtimePassword: testPassword(),
    authPassword: testIdentityPassword(),
  });
  await legacy.query(
    "select public.record_delivery_result($1,'accepted',null,null,200)",
    [first.token],
  );
  await sql.query(
    "update notification_deliveries set claim_expiry=now()-interval '1 second' where claim_token=$1",
    [oldBrowser.token],
  );

  const token = await work.claimDelivery();
  assert.ok(token);
  const dispatch = await work.beginDispatch(token);
  assert.ok(dispatch?.receiptId);
  assert.equal(dispatch.message.tag, oldDispatch.dispatch.message.tag);
  await work.recordReceipt(dispatch.receiptId);
  await work.recordDeliveryResult(token, { kind: 'accepted', statusCode: 201 });
  const receipts = () =>
    sql.query<{ received_at: Date | null }>(
      `select received_at from notification_deliveries where receipt_id=$1`,
      [dispatch.receiptId],
    );
  const [receipt] = await receipts();
  assert.ok(receipt?.received_at instanceof Date);
  await work.recordReceipt(dispatch.receiptId);
  assert.deepEqual(await receipts(), [receipt]);
  assert.deepEqual(
    await sql.query(
      'select outcome,status_code from notification_attempts where status_code is not null order by status_code',
    ),
    [
      { outcome: 'accepted', status_code: 200 },
      { outcome: 'accepted', status_code: 201 },
    ],
  );
  assert.equal(await work.claimDelivery(), null);
});

await test('each worker takes one account request and a bounded batch from one workspace', async (t) => {
  const db = await createDisposableDatabase();
  const sql = await openSession(db.migrationUrl);
  const workerUrl = notificationWorkerUrl(db.runtimeUrl);
  const first = await openSession(workerUrl),
    second = await openSession(workerUrl);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), first.close(), second.close()]);
    } finally {
      await db.destroy();
    }
  });
  const owner = randomUUID(),
    workspace = randomUUID(),
    another = randomUUID();
  await seedWorkspace(db, workspace, [{ accountId: owner, role: 'owner' }]);
  await seedWorkspace(db, another, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    "insert into account_preferences(account_id,time_zone) values($1,'Asia/Tokyo') on conflict(account_id) do update set time_zone='Asia/Tokyo'",
    [owner],
  );
  for (const space of [workspace, another].sort()) {
    await sql.query(
      `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions,due_date,due_time)
      select $1,gen_random_uuid(),'Reminder',gen_random_uuid(),'a',$2,$2,1,'{}',current_date+1,'10:00' from generate_series(1,65)`,
      [space, owner],
    );
    await sql.query(
      "insert into task_reminders(workspace_id,task_id,id,kind) select workspace_id,id,gen_random_uuid(),'automatic' from tasks where workspace_id=$1",
      [space],
    );
  }
  const compute = 'select public.compute_schedules() as processed';
  await first.query('begin');
  assert.deepEqual(await first.query(compute), [{ processed: 64 }]);
  assert.deepEqual(await second.query(compute), [{ processed: 0 }]);
  await first.query('commit');
  await sql.query(
    "update account_preferences set time_zone='America/Chicago' where account_id=$1",
    [owner],
  );
  assert.deepEqual(await second.query(compute), [{ processed: 64 }]);
  assert.deepEqual(await first.query(compute), [{ processed: 1 }]);
  assert.deepEqual(await first.query(compute), [{ processed: 64 }]);
  assert.deepEqual(await second.query(compute), [{ processed: 1 }]);
  assert.deepEqual(
    await sql.query(
      'select preference_version, count(*)::int as count from reminder_schedule group by preference_version',
    ),
    [{ preference_version: 2, count: 130 }],
  );
});

await test('a task change that commits before dispatch cancels the claim', async (t) => {
  const db = await createDisposableDatabase();
  const sql = await openSession(db.migrationUrl);
  const jobs = openNotificationWork(db.runtimeUrl, ['test']);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), jobs.close()]);
    } finally {
      await db.destroy();
    }
  });
  const workspace = randomUUID(),
    owner = randomUUID();
  await seedWorkspace(db, workspace, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    "insert into account_preferences(account_id,time_zone) values($1,'UTC') on conflict(account_id) do update set time_zone='UTC'",
    [owner],
  );
  await sql.query(
    "insert into notification_channels(account_id,id,kind,name,public_config,sealed_config) values($1,gen_random_uuid(),'test','Device','{}','sealed')",
    [owner],
  );
  for (const change of [
    'complete',
    'trash',
    'unassign',
    'nextOccurrence',
  ] as const) {
    const task = randomUUID();
    await sql.query(
      `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions,due_date,due_time)
      values ($1,$2,'Reminder',gen_random_uuid(),'a',$3,$3,1,'{}',(now() at time zone 'UTC')::date,to_char(now() at time zone 'UTC','HH24:MI'))`,
      [workspace, task, owner],
    );
    await sql.query(
      "insert into task_reminders(workspace_id,task_id,id,kind) values($1,$2,gen_random_uuid(),'automatic')",
      [workspace, task],
    );
    async function event(revision: number, field: string) {
      await sql.query(
        'insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields) values($1,$2,$3,$4,$5,$6)',
        [workspace, task, revision, owner, change, JSON.stringify([field])],
      );
    }
    await event(1, 'due');
    await jobs.planDueSchedules();
    const token = await jobs.claimDelivery();
    assert.ok(token);
    const fields = {
      complete: "state='completed'",
      trash: 'trashed_at=now(),trash_token=gen_random_uuid()',
      unassign: 'assignee_id=null',
      nextOccurrence: 'occurrence_id=gen_random_uuid(),due_date=due_date+1',
    };
    await sql.query('begin');
    await sql.query('update tasks set ' + fields[change] + ' where id=$1', [
      task,
    ]);
    await event(2, 'state');
    await sql.query('commit');
    assert.equal(await jobs.beginDispatch(token), null);
    assert.deepEqual(
      await sql.query(
        'select d.state from notification_deliveries d join reminder_schedule s on s.id=d.schedule_id where s.task_id=$1',
        [task],
      ),
      [{ state: 'cancelled' }],
    );
  }
});

await test('a restarted worker catches up on committed reminders within twelve hours of their due time', async (t) => {
  const db = await createDisposableDatabase(),
    sql = await openSession(db.migrationUrl);
  let work = openNotificationWork(db.runtimeUrl, ['test']);
  t.after(async () => {
    try {
      await Promise.all([work.close(), sql.close()]);
    } finally {
      await db.destroy();
    }
  });
  const workspace = randomUUID(),
    owner = randomUUID();
  await seedWorkspace(db, workspace, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    "insert into account_preferences(account_id,time_zone) values($1,'UTC') on conflict(account_id) do update set time_zone='UTC'",
    [owner],
  );
  await sql.query(
    "insert into notification_channels(account_id,id,kind,name,public_config,sealed_config) values($1,gen_random_uuid(),'test','Device','{}','sealed')",
    [owner],
  );
  const ids = new Map<number, string>();
  for (const [minutes, state] of [
    [-60, 'stale'],
    [2, 'pending'],
    [-1, 'pending'],
    [30, 'pending'],
  ] as const) {
    const task = randomUUID();
    ids.set(minutes, task);
    await sql.query(
      `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions,due_date,due_time)
      select $1,$2,'Review',gen_random_uuid(),'a',$3,$3,1,'{}',due::date,to_char(due,'HH24:MI') from
        (select (now() at time zone 'UTC')+make_interval(mins=>$4) as due) d`,
      [workspace, task, owner, minutes],
    );
    await sql.query(
      "insert into task_reminders(workspace_id,task_id,id,kind) values($1,$2,gen_random_uuid(),'automatic')",
      [workspace, task],
    );
    await sql.query(
      "insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields) values($1,$2,1,$3,'create','[\"due\"]')",
      [workspace, task, owner],
    );
    assert.deepEqual(
      await sql.query('select state from reminder_schedule where task_id=$1', [
        task,
      ]),
      [{ state }],
    );
  }
  assert.equal(await work.planDueSchedules(), 1);
  const token = await work.claimDelivery();
  assert.ok(token);
  const dispatch = await work.beginDispatch(token);
  assert.equal(
    dispatch?.message.url,
    '/w/' + workspace + '/tasks/today/' + ids.get(-1),
  );
  assert.match(
    dispatch?.message.body ?? '',
    /^Due \w{3} \d{1,2} \w{3} \d{4}, /,
  );
  const scheduled = await sql.query<{ instant: Date }>(
    'select instant from reminder_schedule where task_id=$1',
    [ids.get(-1)],
  );
  assert.equal(dispatch?.message.timestamp, scheduled[0]?.instant.getTime());
  assert.deepEqual(
    await sql.query(`select attempt, scheduled_at, started_at is not null as started, finished_at, status_code, outcome
      from notification_attempts`),
    [
      {
        attempt: 1,
        scheduled_at: scheduled[0]?.instant,
        started: true,
        finished_at: null,
        status_code: null,
        outcome: null,
      },
    ],
  );
  await work.recordDeliveryResult(token, {
    kind: 'retry',
    afterSeconds: 1,
    statusCode: 429,
  });
  const identity = openIdentityStore(db.runtimeUrl);
  try {
    await identity.account(memberActor(owner, workspace), async (tx) => {
      const preferences = await tx.preferences();
      await tx.savePreferences({
        ...preferences,
        tasks: { ...preferences.tasks, showTaskName: false },
      });
    });
    assert.deepEqual(
      await sql.query('select state from notification_deliveries'),
      [{ state: 'retry' }],
    );
    await sql.query(
      "update notification_deliveries set next_attempt=now() where state='retry'",
    );
    const retry = await work.claimDelivery();
    assert.ok(retry);
    assert.equal((await work.beginDispatch(retry))?.message.title, 'Reminder');
    await work.recordDeliveryResult(retry, {
      kind: 'accepted',
      statusCode: 201,
    });
  } finally {
    await identity.close();
  }
  const attempts = () =>
    sql.query(`select attempt, status_code, outcome, finished_at >= started_at as finished
      from notification_attempts order by attempt`);
  assert.deepEqual(await attempts(), [
    { attempt: 1, status_code: 429, outcome: 'retry', finished: true },
    { attempt: 2, status_code: 201, outcome: 'accepted', finished: true },
  ]);
  await sql.query(
    `update notification_attempts set started_at=now()-interval '169 hours' where attempt=1`,
  );
  await work.planDueSchedules();
  assert.deepEqual(await attempts(), [
    { attempt: 2, status_code: 201, outcome: 'accepted', finished: true },
  ]);
  await sql.query(
    'update account_preferences set automatic_reminder_minutes=60 where account_id=$1',
    [owner],
  );
  await work.computeSchedules();
  assert.deepEqual(
    await sql.query('select state from reminder_schedule where task_id=$1', [
      ids.get(30),
    ]),
    [{ state: 'stale' }],
  );
  const restored = ids.get(30);
  await sql.query(
    'update tasks set trashed_at=now(),trash_token=gen_random_uuid() where id=$1',
    [restored],
  );
  await sql.query(
    "insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields) values($1,$2,2,$3,'trash','[]')",
    [workspace, restored, owner],
  );
  await sql.query(
    'update tasks set trashed_at=null,trash_token=null where id=$1',
    [restored],
  );
  await sql.query(
    "insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields) values($1,$2,3,$3,'restore','[]')",
    [workspace, restored, owner],
  );
  assert.deepEqual(
    await sql.query('select state from reminder_schedule where task_id=$1', [
      restored,
    ]),
    [{ state: 'stale' }],
  );
  await work.close();
  await sql.query(
    `update reminder_schedule set state='pending', instant=now() -
      case when task_id=$1 then interval '2 hours' else interval '13 hours' end
      where task_id in ($1,$2)`,
    [ids.get(2), ids.get(-60)],
  );
  work = openNotificationWork(db.runtimeUrl, ['test']);
  assert.equal(await work.planDueSchedules(), 2);
  assert.deepEqual(
    await sql.query('select state from reminder_schedule where task_id=$1', [
      ids.get(2),
    ]),
    [{ state: 'planned' }],
  );
  assert.deepEqual(
    await sql.query(
      'select state,outcome_reason from reminder_schedule where task_id=$1',
      [ids.get(-60)],
    ),
    [{ state: 'stale', outcome_reason: 'missed_window' }],
  );
  assert.equal((await work.health())?.missedSchedules, 1);
  const catchUpToken = await work.claimDelivery();
  assert.ok(catchUpToken);
  assert.match(
    (await work.beginDispatch(catchUpToken))?.message.url ?? '',
    new RegExp(ids.get(2) + '$'),
  );
});

await test('a queued push names the deadline date of the occurrence it was sent for', async (t) => {
  const db = await createDisposableDatabase();
  const sql = await openSession(db.migrationUrl);
  const store = openWorkspaceStore(db.runtimeUrl, createDocumentService());
  const work = openNotificationWork(db.runtimeUrl, ['webpush']);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), store.close(), work.close()]);
    } finally {
      await db.destroy();
    }
  });
  const workspace = randomUUID(),
    owner = randomUUID(),
    editor = randomUUID(),
    task = randomUUID(),
    occurrenceId = randomUUID();
  const zone = 'Asia/Kolkata';
  await seedWorkspace(db, workspace, [
    { accountId: owner, role: 'owner' },
    { accountId: editor, role: 'editor' },
  ]);
  await sql.query(
    `insert into account_preferences(account_id,time_zone,automatic_reminder_minutes)
     values($1,$3,null),($2,'UTC',null) on conflict(account_id) do update
     set time_zone=excluded.time_zone,automatic_reminder_minutes=null`,
    [owner, editor, zone],
  );
  await sql.query(
    `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
     values($1,gen_random_uuid(),'webpush','Phone','{}','sealed')`,
    [owner],
  );
  const dueInstant = Date.now() - 60_000;
  const due = floatingTimeAt(dueInstant, zone);
  function write(account: string, command: TaskWrite) {
    return store.transact(memberActor(account, workspace), workspace, (tx) =>
      tx.tasks().write({
        taskId: task,
        command,
        mutationId: randomUUID(),
        deviceId: 'test',
        grantId: null,
        digest: 'a'.repeat(64),
      }),
    );
  }
  const created = await write(owner, {
    kind: 'create',
    task: {
      id: task,
      occurrenceId,
      title: 'Daily task',
      position: 'a',
      due,
      repeat: {
        anchor: due.date,
        interval: 1,
        pattern: { frequency: 'daily' },
      },
      reminders: [{ id: randomUUID(), kind: 'relative', minutes: 0 }],
    },
  });
  assert.equal(created.ok && created.value.kind, 'applied');
  assert.equal(await work.planDueSchedules(), 1);
  const token = await work.claimDelivery();
  assert.ok(token);
  const queued = await work.beginDispatch(token);
  assert.ok(queued);
  await work.recordDeliveryResult(token, { kind: 'accepted' });

  const completed = await write(editor, {
    kind: 'complete',
    occurrenceId,
    completionId: randomUUID(),
  });
  assert.ok(completed.ok && completed.value.kind === 'completed');
  const nextDay = floatingTimeAt(dueInstant + 24 * 60 * 60_000, zone).date;
  assert.deepEqual(completed.value.task.due, { ...due, date: nextDay });
  assert.equal(await work.planDueSchedules(), 0);
  assert.equal(await work.claimDelivery(), null);
  const [next] = await sql.query<{ instant: Date; state: string }>(
    'select instant,state from reminder_schedule where task_id=$1 and occurrence_id=$2',
    [task, completed.value.task.occurrenceId],
  );
  assert.equal(next?.state, 'pending');
  assert.equal(
    next?.instant.getTime(),
    resolveTaskTime(nextDay, due.time, zone),
  );

  const [date] = await sql.query<{ label: string }>(
    "select to_char($1::date,'Dy FMDD Mon YYYY') as label",
    [due.date],
  );
  assert.equal(queued.message.body, `Due ${date?.label}, ${due.time}`);
});

await test('notification bodies use the local deadline date and time', async (t) => {
  const db = await createDisposableDatabase(),
    sql = await openSession(db.migrationUrl);
  t.after(async () => {
    try {
      await sql.close();
    } finally {
      await db.destroy();
    }
  });
  assert.deepEqual(
    await sql.query(
      "select notesapp_deadline_label(date '2026-12-01','04:15','UTC',timestamptz '2026-12-01 04:15:00Z') as label",
    ),
    [{ label: 'Due Tue 1 Dec 2026, 04:15' }],
  );
  for (const [date, time, label] of [
    ['2026-12-01', '10:30', 'Due Tue 1 Dec 2026, 10:30'],
    ['2026-12-01', '14:30', 'Due Tue 1 Dec 2026, 14:30'],
    ['2026-12-02', '10:00', 'Due Wed 2 Dec 2026, 10:00'],
    ['2026-12-04', '10:00', 'Due Fri 4 Dec 2026, 10:00'],
    ['2026-12-01', '09:00', 'Overdue since Tue 1 Dec 2026, 09:00'],
    ['2026-11-30', null, 'Overdue since Mon 30 Nov 2026'],
    [null, null, 'Task reminder'],
  ]) {
    assert.deepEqual(
      await sql.query(
        "select notesapp_deadline_label($1,$2,'Asia/Kolkata','2026-12-01T05:00:00Z') as label",
        [date, time],
      ),
      [{ label }],
    );
  }
});

await test('service channels stay saved across rollback and only workers with the adapter can claim them', async (t) => {
  const db = await createDisposableDatabase();
  const owner = randomUUID();
  const space = randomUUID();
  const task = randomUUID();
  const occurrence = randomUUID();
  const bark = randomUUID();
  const ntfy = randomUUID();
  const sql = await openSession(db.migrationUrl);
  const oldAccount = await openSession(db.runtimeUrl, owner);
  const oldWorker = await openSession(notificationWorkerUrl(db.runtimeUrl));
  const current = openNotificationWork(db.runtimeUrl, ['bark', 'ntfy']);
  const identity = openIdentityStore(db.runtimeUrl);
  t.after(async () => {
    try {
      await Promise.all([
        sql.close(),
        oldAccount.close(),
        oldWorker.close(),
        current.close(),
        identity.close(),
      ]);
    } finally {
      await db.destroy();
    }
  });
  await seedWorkspace(db, space, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    "insert into account_preferences(account_id,time_zone) values($1,'UTC') on conflict(account_id) do update set time_zone='UTC'",
    [owner],
  );
  await sql.query(
    `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions)
    values($1,$2,'Request garden access',$3,'a',$4,$4,1,'{}')`,
    [space, task, occurrence, owner],
  );
  await sql.query(
    `insert into task_reminders(workspace_id,task_id,id,kind,local_date,local_time,occurrence_id)
    values($1,$2,gen_random_uuid(),'absolute',(now() at time zone 'UTC')::date,to_char(now() at time zone 'UTC','HH24:MI'),$3)`,
    [space, task, occurrence],
  );
  await oldAccount.query(
    `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
    values($1,$2,'ntfy','Existing ntfy','{"server":"https://ntfy.example","topic":"reminders"}','old-sealed')`,
    [owner, ntfy],
  );
  const actor = memberActor(owner, space);
  await identity.account(actor, (tx) =>
    tx.channels().add({
      channel: {
        id: bark,
        kind: 'bark',
        name: 'iPhone',
        publicConfig: { server: 'https://api.day.app' },
        enabled: true,
        showTaskName: true,
        revision: 1,
        lastSuccess: null,
        failureCount: 0,
        disabledReason: null,
      },
      sealedConfig: 'new-sealed',
    }),
  );

  const list = () =>
    oldAccount.query('select kind,public_config from notification_channels');
  assert.deepEqual(await list(), [
    {
      kind: 'ntfy',
      public_config: { server: 'https://ntfy.example', topic: 'reminders' },
    },
  ]);
  assert.equal(
    (await identity.account(actor, (tx) => tx.channels().list())).length,
    2,
  );
  await oldAccount.query(
    'update account_preferences set task_show_name=false where account_id=$1',
    [owner],
  );
  await current.computeSchedules();
  assert.equal(await current.planDueSchedules(), 1);
  const oldClaim = async () =>
    (
      await oldWorker.query<{ token: string | null }>(
        'select public.claim_deliveries() as token',
      )
    )[0]?.token;
  const oldToken = await oldClaim();
  assert.ok(oldToken);
  assert.equal(
    (await current.beginDispatch(oldToken))?.sealedConfig,
    'old-sealed',
  );
  await oldWorker.query('select public.record_delivery_result($1,$2,$3,$4)', [
    oldToken,
    'accepted',
    null,
    null,
  ]);
  assert.deepEqual(
    await sql.query(
      'select attempt,outcome,status_code from notification_attempts',
    ),
    [{ attempt: 1, outcome: 'accepted', status_code: null }],
  );
  assert.equal(await oldClaim(), null);

  const newToken = await current.claimDelivery();
  assert.ok(newToken);
  const dispatch = await current.beginDispatch(newToken);
  assert.equal(dispatch?.kind, 'bark');
  assert.equal(dispatch.message.title, 'Reminder');
  assert.equal(dispatch?.sealedConfig, 'new-sealed');
  await current.recordDeliveryResult(newToken, { kind: 'accepted' });
  assert.equal(await current.claimDelivery(), null);
});

await test('a reminder expires while its browser push sender is unavailable', async (t) => {
  const db = await createDisposableDatabase();
  const owner = randomUUID();
  const space = randomUUID();
  const task = randomUUID();
  const occurrence = randomUUID();
  const sql = await openSession(db.migrationUrl);
  const withoutPush = openNotificationWork(db.runtimeUrl, ['ntfy']);
  const withPush = openNotificationWork(db.runtimeUrl, ['ntfy', 'webpush']);
  t.after(async () => {
    try {
      await Promise.all([sql.close(), withoutPush.close(), withPush.close()]);
    } finally {
      await db.destroy();
    }
  });
  await seedWorkspace(db, space, [{ accountId: owner, role: 'owner' }]);
  await sql.query(
    "insert into account_preferences(account_id,time_zone) values($1,'UTC') on conflict(account_id) do update set time_zone='UTC'",
    [owner],
  );
  await sql.query(
    `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions)
    values($1,$2,'Review the volunteer rota',$3,'a',$4,$4,1,'{}')`,
    [space, task, occurrence, owner],
  );
  await sql.query(
    `insert into task_reminders(workspace_id,task_id,id,kind,local_date,local_time,occurrence_id)
    values($1,$2,gen_random_uuid(),'absolute',(now() at time zone 'UTC')::date,to_char(now() at time zone 'UTC','HH24:MI'),$3)`,
    [space, task, occurrence],
  );
  await sql.query(
    `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
    values($1,gen_random_uuid(),'webpush','Browser','{"browser":"Browser"}','sealed')`,
    [owner],
  );
  await withoutPush.computeSchedules();
  assert.equal(await withoutPush.planDueSchedules(), 1);
  const deliveries = () =>
    sql.query('select state from notification_deliveries');
  assert.equal(await withoutPush.claimDelivery(), null);
  assert.deepEqual(await deliveries(), [{ state: 'pending' }]);
  await sql.query(
    "update reminder_schedule set instant=now()-interval '12 hours 1 minute'",
  );
  assert.equal(await withoutPush.claimDelivery(), null);
  await withoutPush.planDueSchedules();
  assert.deepEqual(await deliveries(), [{ state: 'dead_letter' }]);
  assert.equal(await withPush.claimDelivery(), null);
});
