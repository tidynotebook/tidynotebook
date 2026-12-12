import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  authRole,
  createDocumentService,
  createTestDatabase,
  dropTestDatabase,
  runMigrations,
  runtimeRole,
  testAuthPassword,
  testRuntimePassword,
  withCredentials,
} from '@tidynotebook/storage-server';
import {
  createDisposableDatabase,
  openSession,
  seedWorkspace,
  testServerUrl,
  type TestSession,
} from './support/database.ts';
import {
  migrationsBefore,
  seedEarlierWorkspace,
} from './support/earlier-schema.ts';

await test('the task sort upgrade syncs existing creation dates in bounded pages', async (t) => {
  const earlier = await migrationsBefore('0055_task_list_sorts');
  t.after(() => earlier.remove());
  const serverUrl = testServerUrl();
  const name = `notesapp_test_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const migrationUrl = await createTestDatabase(serverUrl, name);
  const database = {
    name,
    migrationUrl,
    runtimeUrl: withCredentials(migrationUrl, runtimeRole, testRuntimePassword),
    authUrl: withCredentials(migrationUrl, authRole, testAuthPassword),
    destroy: () => dropTestDatabase(serverUrl, name),
  };
  t.after(() => database.destroy());
  const options = {
    databaseUrl: migrationUrl,
    documents: createDocumentService(),
    runtimePassword: testRuntimePassword,
    authPassword: testAuthPassword,
  };
  await runMigrations({ ...options, migrationsFolder: earlier.folder });
  const owner = randomUUID(),
    workspace = randomUUID();
  await seedEarlierWorkspace(database, workspace, [
    { accountId: owner, role: 'owner' },
  ]);
  const session = await openSession(database.migrationUrl);
  try {
    const added = '2026-11-01T10:00:00.000Z';
    await session.query(
      `with made as (
        insert into tasks (workspace_id,id,title,occurrence_id,position,revision,field_revisions,created_by)
        select $1,gen_random_uuid(),'Sample task ' || n,gen_random_uuid(),'a',2,'{}',$2
        from generate_series(1,101) n returning id
      )
      insert into task_events(workspace_id,task_id,revision,account_id,command,changed_fields,at)
      select $1,id,1,$2,'create','[]',$3 from made`,
      [workspace, owner, added],
    );
    const [old] = await session.query<{ cursor: string }>(
      'select last_cursor::text as cursor from workspace_cursors where workspace_id=$1',
      [workspace],
    );
    assert.ok(old);
    await runMigrations(options);
    const rows = await session.query(
      `select count(*)::int as size from sync_changes
      where workspace_id=$1 and cursor>$2 and entity_kind='task' and not visible_to_version_one
        and (payload->'task'->>'createdAt')::timestamptz=$3
        and (payload->'task'->>'revision')::int=2
      group by cursor order by cursor`,
      [workspace, old.cursor, added],
    );
    assert.deepEqual(rows, [{ size: 100 }, { size: 1 }]);
  } finally {
    await session.close();
  }
});

await test('task rows follow workspace roles through Trash and purge', async (t) => {
  const database = await createDisposableDatabase();
  const sessions: TestSession[] = [];
  t.after(async () => {
    try {
      await Promise.all(sessions.map((session) => session.close()));
    } finally {
      await database.destroy();
    }
  });
  async function connect(accountId: string) {
    const session = await openSession(database.runtimeUrl, accountId);
    sessions.push(session);
    return session;
  }
  const owner = randomUUID(),
    editor = randomUUID(),
    viewer = randomUUID();
  const workspaceId = randomUUID(),
    taskId = randomUUID(),
    occurrenceId = randomUUID();
  await seedWorkspace(database, workspaceId, [
    { accountId: owner, role: 'owner' },
    { accountId: editor, role: 'editor' },
    { accountId: viewer, role: 'viewer' },
  ]);
  const admin = await connect(owner);
  const writer = await connect(editor);
  const reader = await connect(viewer);
  const outsider = await connect(randomUUID());
  const insert = `insert into tasks (workspace_id,id,title,occurrence_id,position,revision,field_revisions,created_by)
       values ($1,$2,'Visit', $3,'a',1,'{}',$4)`;
  const fields = [workspaceId, taskId, occurrenceId, editor];
  assert.equal((await reader.failure(insert, fields)).code, '42501');
  await writer.query(insert, fields);
  const readTask = 'select title from tasks where id=$1';
  assert.deepEqual(await reader.query(readTask, [taskId]), [
    { title: 'Visit' },
  ]);
  assert.deepEqual(await outsider.query(readTask, [taskId]), []);
  await admin.query(
    "insert into account_preferences(account_id,time_zone,automatic_reminder_minutes) values ($1,'Asia/Kolkata',null) on conflict(account_id) do update set time_zone=excluded.time_zone,automatic_reminder_minutes=null",
    [owner],
  );
  const migration = await openSession(database.migrationUrl);
  sessions.push(migration);
  const requestVersion =
    'select preference_version from schedule_requests where account_id=$1';
  assert.deepEqual(await migration.query(requestVersion, [owner]), [
    { preference_version: 1 },
  ]);
  await admin.query(
    "update account_preferences set theme='dark' where account_id=$1",
    [owner],
  );
  assert.deepEqual(await migration.query(requestVersion, [owner]), [
    { preference_version: 1 },
  ]);
  await admin.query(
    'update account_preferences set time_zone_automatic=false where account_id=$1',
    [owner],
  );
  assert.deepEqual(await migration.query(requestVersion, [owner]), [
    { preference_version: 2 },
  ]);
  const clock = 'select * from notesapp_task_clock($1,$2,$3)';
  assert.deepEqual(await reader.query(clock, [workspaceId, owner, editor]), [
    { zone: 'Asia/Kolkata', automatic_minutes: null },
  ]);
  assert.deepEqual(
    await reader.query(clock, [workspaceId, null, randomUUID()]),
    [{ zone: 'Asia/Kolkata', automatic_minutes: null }],
  );
  assert.deepEqual(
    await outsider.query(clock, [workspaceId, owner, editor]),
    [],
  );
  await writer.query('update tasks set assignee_id=$2 where id=$1', [
    taskId,
    viewer,
  ]);
  assert.deepEqual(
    await admin.query(
      'select notesapp_change_workspace_member($1,$2,null,false) as outcome',
      [workspaceId, viewer],
    ),
    [{ outcome: 'ok' }],
  );
  assert.deepEqual(
    await writer.query('select assignee_id,revision from tasks where id=$1', [
      taskId,
    ]),
    [{ assignee_id: null, revision: 2 }],
  );
  assert.deepEqual(
    await writer.query(
      `select c.payload->'task'->>'title' as title from sync_changes c
    join sync_changes m on m.workspace_id=c.workspace_id and m.cursor=c.cursor
    where c.entity_kind='task' and not c.visible_to_version_one and c.entity_id=$1 and m.entity_kind='membership' and m.entity_id=$2`,
      [taskId, viewer],
    ),
    [{ title: 'Visit' }],
  );
  const channelId = randomUUID();
  const channel = `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
    values ($1,$2,'webpush','Browser','{}','sealed')`;
  assert.equal(
    (await reader.failure(channel, [owner, channelId])).code,
    '42501',
  );
  await admin.query(channel, [owner, channelId]);
  const readChannel = 'select id from notification_channels where id=$1';
  assert.deepEqual(await admin.query(readChannel, [channelId]), [
    { id: channelId },
  ]);
  assert.deepEqual(await writer.query(readChannel, [channelId]), []);
  const token = randomUUID(),
    notesOnlyToken = randomUUID();
  const reminderId = randomUUID(),
    completionId = randomUUID();
  await writer.query(
    "insert into task_reminders (workspace_id,task_id,id,kind,minutes) values ($1,$2,$3,'relative',30)",
    [workspaceId, taskId, reminderId],
  );
  await writer.query(
    'insert into task_completions (workspace_id,task_id,id,occurrence_id,completed_at,completed_by) values ($1,$2,$3,$4,now(),$5)',
    [workspaceId, taskId, completionId, randomUUID(), editor],
  );
  await admin.query('begin');
  for (const [hash, includeTasks] of [
    [token, true],
    [notesOnlyToken, false],
  ] as const) {
    await admin.query(
      `insert into snapshots (token_hash,workspace_id,account_id,cursor,item_count,page_size,expires_at,protocol_version,includes_notes,includes_tasks)
       values ($1,$2,$3,0,$4,20,now()-interval '1 minute',2,$5,$6)`,
      [
        hash,
        workspaceId,
        owner,
        includeTasks ? 1 : 0,
        !includeTasks,
        includeTasks,
      ],
    );
    await admin.query(
      "select notesapp_freeze_snapshot_tasks($1,now()- interval '90 days')",
      [hash],
    );
  }
  await admin.query('commit');
  const item =
    'insert into snapshot_items (token_hash,ordinal,workspace_id,kind,payload) values ($1,$2,$3,$4,$5)';
  assert.equal(
    (await admin.failure(item, [token, 1, workspaceId, 'file', {}])).code,
    '23514',
  );
  assert.equal(
    (await admin.failure(item, [token, 1, workspaceId, 'task', null])).code,
    '23514',
  );
  assert.equal(
    (await admin.failure(item, [token, 1, workspaceId, 'task_completion', {}]))
      .code,
    '23514',
  );
  const visibleItems = 'select ordinal from snapshot_items where token_hash=$1';
  assert.deepEqual(await admin.query(visibleItems, [token]), [{ ordinal: 0 }]);
  assert.deepEqual(await admin.query(visibleItems, [notesOnlyToken]), []);
  const purge = 'delete from tasks where id=$1 returning id';
  assert.deepEqual(await admin.query(purge, [taskId]), []);
  assert.deepEqual(
    await reader.query(
      "update tasks set title='Changed' where id=$1 returning id",
      [taskId],
    ),
    [],
  );
  await writer.query(
    'insert into task_completions (workspace_id,task_id,id,occurrence_id,completed_at,completed_by) values ($1,$2,$3,$4,now(),$5)',
    [workspaceId, taskId, randomUUID(), occurrenceId, editor],
  );
  assert.equal(
    (
      await writer.failure(
        'insert into task_completions (workspace_id,task_id,id,occurrence_id,completed_at,completed_by) values ($1,$2,$3,$4,now(),$5)',
        [workspaceId, taskId, randomUUID(), occurrenceId, editor],
      )
    ).code,
    '23505',
  );
  await writer.query(
    'update tasks set trashed_at=now(),trash_token=$2 where id=$1',
    [taskId, randomUUID()],
  );
  assert.deepEqual(await writer.query(purge, [taskId]), []);
  assert.deepEqual(await admin.query(purge, [taskId]), [{ id: taskId }]);
  assert.deepEqual(
    await admin.query(
      "select payload->'task'->>'title' as title,payload->'task'->'reminders'->0->>'id' as reminder,payload->'completions'->0->>'id' as completion from snapshot_items where token_hash=$1",
      [token],
    ),
    [{ title: 'Visit', reminder: reminderId, completion: completionId }],
  );
  await admin.query(
    "select * from notesapp_cleanup_sync(now(),now()-interval '90 days')",
  );
  assert.deepEqual(await admin.query(visibleItems, [token]), []);
  assert.deepEqual(
    await admin.query('select id from task_completions where task_id=$1', [
      taskId,
    ]),
    [],
  );
});

await test('task assignment and reminder delivery follow workspace membership in one transaction', async (t) => {
  const database = await createDisposableDatabase();
  const owner = randomUUID(),
    member = randomUUID(),
    other = randomUUID();
  const workspace = randomUUID(),
    second = randomUUID();
  const sessions: TestSession[] = [];
  t.after(async () => {
    try {
      await Promise.all(sessions.map((session) => session.close()));
    } finally {
      await database.destroy();
    }
  });
  await seedWorkspace(database, workspace, [
    { accountId: owner, role: 'owner' },
    { accountId: member, role: 'editor' },
  ]);
  await seedWorkspace(database, second, [
    { accountId: other, role: 'owner' },
    { accountId: member, role: 'viewer' },
  ]);
  const admin = await openSession(database.runtimeUrl, owner);
  sessions.push(admin);
  const migration = await openSession(database.migrationUrl);
  sessions.push(migration);
  const task = randomUUID(),
    occurrence = randomUUID(),
    reminder = randomUUID(),
    schedule = randomUUID(),
    channel = randomUUID(),
    claim = randomUUID();
  const insertTask = `insert into tasks(workspace_id,id,title,occurrence_id,position,revision,field_revisions,created_by,assignee_id,due_date)
    values($1,$2,'Meeting',$3,'a',1,'{}',$4,$5,'2026-12-01')`;
  assert.equal(
    (
      await admin.failure(insertTask, [
        workspace,
        task,
        occurrence,
        owner,
        other,
      ])
    ).code,
    '23503',
  );
  await admin.query(insertTask, [workspace, task, occurrence, owner, member]);
  const changeTime = 'update tasks set due_time=$2 where id=$1';
  for (const valid of ['00:00', '09:07', '23:59', null])
    await admin.query(changeTime, [task, valid]);
  for (const invalid of ['24:00', '12:60', '4:09', '00:00:00', '']) {
    assert.equal(
      (await admin.failure(changeTime, [task, invalid])).code,
      '23514',
    );
  }
  assert.equal(
    (
      await admin.failure('update tasks set assignee_id=$2 where id=$1', [
        task,
        other,
      ])
    ).code,
    '23503',
  );
  await admin.query(
    "insert into task_reminders(workspace_id,task_id,id,kind,minutes) values($1,$2,$3,'relative',10)",
    [workspace, task, reminder],
  );
  await migration.query(
    `insert into reminder_schedule(workspace_id,id,task_id,reminder_id,occurrence_id,recipient_id,instant,generation,preference_version,state)
    values($1,$2,$3,$4,$5,$6,now(),1,1,'planned')`,
    [workspace, schedule, task, reminder, occurrence, member],
  );
  await migration.query(
    `insert into notification_channels(account_id,id,kind,name,public_config,sealed_config)
    values($1,$2,'webpush','Browser','{}','sealed')`,
    [member, channel],
  );
  await migration.query(
    `insert into notification_deliveries(workspace_id,schedule_id,generation,channel_id,recipient_id,channel_revision,state,next_attempt,claim_token,claim_expiry)
    values($1,$2,1,$3,$4,1,'claimed',now(),$5,now()+interval '1 minute')`,
    [workspace, schedule, channel, member, claim],
  );
  const read = () =>
    migration.query(
      `select t.assignee_id,t.revision,s.state as schedule,d.state as delivery,d.claim_token,
    (select count(*)::int from memberships m where m.workspace_id=t.workspace_id and m.account_id=$2) as members
    from tasks t join reminder_schedule s on s.workspace_id=t.workspace_id and s.task_id=t.id
    join notification_deliveries d on d.workspace_id=s.workspace_id and d.schedule_id=s.id where t.id=$1`,
      [task, member],
    );
  const original = [
    {
      assignee_id: member,
      revision: 1,
      schedule: 'planned',
      delivery: 'claimed',
      claim_token: claim,
      members: 1,
    },
  ];
  const remove = () =>
    admin.query(
      'select notesapp_change_workspace_member($1,$2,null,false) as result',
      [workspace, member],
    );
  await admin.query('begin');
  assert.deepEqual(await remove(), [{ result: 'ok' }]);
  assert.deepEqual(await read(), original);
  await admin.query('rollback');
  assert.deepEqual(await read(), original);
  assert.deepEqual(await remove(), [{ result: 'ok' }]);
  assert.deepEqual(await read(), [
    {
      assignee_id: null,
      revision: 2,
      schedule: 'cancelled',
      delivery: 'cancelled',
      claim_token: null,
      members: 0,
    },
  ]);
  assert.equal(
    (
      await admin.failure('update tasks set assignee_id=$2 where id=$1', [
        task,
        member,
      ])
    ).code,
    '23503',
  );
});
