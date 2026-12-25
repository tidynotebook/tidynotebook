import assert from 'node:assert/strict';
import test from 'node:test';
import { checkAnalyticsEvent } from '@tidynotebook/core';
import {
  changesetFacts,
  editedNotes,
  operationEvents,
  type OperationFacts,
} from './operations.ts';

const markdown = { kind: 'markdown', text: 'secret text' };

function facts(overrides: Partial<OperationFacts> = {}): OperationFacts {
  return { client: 'web', body: {}, params: {}, answer: {}, ...overrides };
}

await test('a changeset counts new, trashed, restored and edited notes', () => {
  const body = {
    expectedHeads: { a: null, b: 'r1', c: 'r2', d: 'r3', e: 'r4', f: 'r5' },
    revisions: [
      { fileId: 'a', parents: [], content: markdown },
      { fileId: 'a', parents: [], content: markdown },
      { fileId: 'b', parents: ['r1'], deleted: true, content: markdown },
      { fileId: 'c', parents: ['r2'], restoredFrom: 'r0', content: markdown },
      { fileId: 'd', parents: ['r3'], content: markdown },
      { fileId: 'd', parents: ['r3'], content: markdown },
      { fileId: 'e', parents: ['r4'], content: { kind: 'attachment' } },
      { fileId: 'f', parents: ['r5'], restoredFrom: 'r5', content: markdown },
    ],
  };
  assert.deepEqual(changesetFacts(body), {
    created: 1,
    trashed: 1,
    restored: 1,
    edited: ['d'],
  });
  assert.deepEqual(changesetFacts({}), {
    created: 0,
    trashed: 0,
    restored: 0,
    edited: [],
  });
});

await test('a changeset sends at most twenty events of one kind', () => {
  const revisions = Array.from({ length: 30 }, (_, index) => ({
    fileId: `f${String(index)}`,
    parents: [],
    content: markdown,
  }));
  const expectedHeads = Object.fromEntries(
    revisions.map((revision) => [revision.fileId, null]),
  );
  const events = operationEvents(
    'commitChangeset',
    facts({ client: 'mcp', body: { revisions, expectedHeads } }),
  );
  assert.equal(events.length, 20);
  assert.deepEqual(events[0], {
    name: 'note.created',
    properties: { origin: 'mcp' },
  });
});

await test('each operation event passes the catalog and holds no content', () => {
  const cases: [Parameters<typeof operationEvents>[0], OperationFacts][] = [
    ['createWorkspace', facts({ body: { name: 'Private plans' } })],
    [
      'createWorkspaceInvites',
      facts({
        body: { role: 'editor' },
        answer: { results: [{ email: 'a', outcome: 'created' }] },
      }),
    ],
    ['acceptWorkspaceInvite', facts({ answer: { role: 'viewer' } })],
    [
      'createTask',
      facts({
        client: 'api',
        body: { title: 'Call the bank', due: '2026-12-09', reminders: [{}] },
      }),
    ],
    ['completeTask', facts()],
    ['createPublishedLink', facts({ body: { password: 'hunter2' } })],
    ['createApiKey', facts({ body: { name: 'Laptop' } })],
    ['exportNote', facts()],
    ['exportWorkspace', facts()],
    ['completeWorkspaceImport', facts({ answer: { notes: 42 } })],
    [
      'uploadAttachment',
      facts({ answer: { mediaType: 'image/png', size: 2_000_000 } }),
    ],
    ['restoreRevision', facts()],
    ['createFile', facts({ body: { path: 'diary.md' } })],
    ['deleteFile', facts()],
  ];
  const names: string[] = [];
  for (const [id, input] of cases) {
    for (const event of operationEvents(id, input)) {
      names.push(event.name);
      const check = checkAnalyticsEvent(event.name, event.properties);
      assert.ok(check.ok, `${id}: ${event.name}`);
      const text = JSON.stringify(event);
      for (const secret of ['Private', 'bank', 'hunter2', 'Laptop', 'diary'])
        assert.ok(!text.includes(secret), `${id} leaks ${secret}`);
    }
  }
  assert.deepEqual(names, [
    'workspace.created',
    'workspace.member_invited',
    'workspace.member_joined',
    'task.created',
    'reminder.scheduled',
    'task.completed',
    'note.published',
    'api_key.created',
    'export.started',
    'export.started',
    'import.completed',
    'attachment.uploaded',
    'history.restored',
    'note.created',
    'note.trashed',
  ]);
});

await test('an unknown role or an operation with no event sends nothing', () => {
  assert.deepEqual(
    operationEvents('createWorkspaceInvites', facts({ body: { role: 'x' } })),
    [],
  );
  assert.deepEqual(operationEvents('getAccount', facts()), []);
});

await test('edited notes come from a changeset or a file update', () => {
  assert.deepEqual(
    editedNotes('updateFile', facts({ params: { fileId: 'n1' } })),
    ['n1'],
  );
  assert.deepEqual(
    editedNotes('appendToNote', facts({ params: { fileId: 'n2' } })),
    ['n2'],
  );
  assert.deepEqual(editedNotes('getAccount', facts()), []);
});

await test('lines for a daily note count as a new note only when they make it', () => {
  const daily = (parents: readonly string[]) =>
    facts({ answer: { revision: { fileId: 'd1', parents } } });
  const names = (input: OperationFacts) =>
    operationEvents('appendToDailyNote', input).map(({ name }) => name);
  assert.deepEqual(names(daily([])), ['note.created']);
  assert.deepEqual(editedNotes('appendToDailyNote', daily([])), []);
  assert.deepEqual(names(daily(['v1'])), []);
  assert.deepEqual(editedNotes('appendToDailyNote', daily(['v1'])), ['d1']);
});
