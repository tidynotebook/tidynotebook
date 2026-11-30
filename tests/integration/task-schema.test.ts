import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  createDisposableDatabase,
  openSession,
  seedWorkspace,
  type TestSession,
} from './support/database.ts';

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
    values ($1,$2,'webPush','Browser','{}','sealed')`;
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
  const token = randomUUID();
  await admin.query(
    `insert into snapshots (token_hash,workspace_id,account_id,cursor,item_count,page_size,expires_at,protocol_version,includes_notes,includes_tasks)
     values ($1,$2,$3,0,1,20,now()-interval '1 minute',2,false,true)`,
    [token, workspaceId, owner],
  );
  const item =
    'insert into snapshot_items (token_hash,ordinal,workspace_id,kind,payload) values ($1,$2,$3,$4,$5)';
  await admin.query(item, [
    token,
    0,
    workspaceId,
    'task',
    { task: { id: taskId, title: 'Visit' }, completions: [] },
  ]);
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
  await admin.query(
    "select * from notesapp_cleanup_sync(now(),now()-interval '90 days')",
  );
  assert.deepEqual(await admin.query(visibleItems, [token]), []);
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
    await admin.query('select id from task_completions where task_id=$1', [
      taskId,
    ]),
    [],
  );
});
