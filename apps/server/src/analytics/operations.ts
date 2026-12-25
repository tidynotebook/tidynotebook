/**
 * The analytics events of the contract operations.
 *
 * One table names the events that a successful operation causes, so no
 * route handler holds analytics code. An event reads only fixed facts of the
 * request or the answer: a role, whether a field is set, a count range. It
 * never reads a title, a path, a note or an address.
 */
import type { OperationId } from '@tidynotebook/api-contract';
import { countBucket, sizeBucket } from '@tidynotebook/core';
import { readProperty } from '../values.ts';
import type { ActiveClient, CaptureRequest } from './recorder.ts';

export type OperationFacts = {
  readonly client: ActiveClient;
  readonly body: unknown;
  readonly params: unknown;
  readonly answer: unknown;
};

/** A changeset can hold many files. More events than this add nothing. */
const maxEventsPerChangeset = 20;

function isSet(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

function noteSource(client: ActiveClient): 'editor' | 'mcp' | 'api' {
  return client === 'web' ? 'editor' : client;
}

function inviteRole(value: unknown): 'admin' | 'editor' | 'viewer' | null {
  return value === 'admin' || value === 'editor' || value === 'viewer'
    ? value
    : null;
}

/** The invitations that a request made, from its answer, not its body. */
function madeInvitations(answer: unknown): number {
  const results = readProperty(answer, 'results');
  return Array.isArray(results)
    ? results.filter((result) => readProperty(result, 'outcome') === 'created')
        .length
    : 0;
}

function attachmentKind(mediaType: unknown): 'image' | 'pdf' | 'other' {
  if (typeof mediaType !== 'string') return 'other';
  if (mediaType.startsWith('image/')) return 'image';
  return mediaType === 'application/pdf' ? 'pdf' : 'other';
}

/**
 * The note facts of one changeset. A revision with no parent of a file that
 * the client saw absent is a new note. A deleted revision moves a note to
 * Trash. A revision with `restoredFrom` restores history, and counts as nothing
 * when it names its parent, because it then ends a move to Trash. Any other
 * revision changes a note. Attachment revisions count as nothing here.
 */
export type ChangesetFacts = {
  readonly created: number;
  readonly trashed: number;
  readonly restored: number;
  readonly edited: readonly string[];
};

export function changesetFacts(body: unknown): ChangesetFacts {
  const revisions = readProperty(body, 'revisions');
  const heads = readProperty(body, 'expectedHeads');
  const facts = { created: 0, trashed: 0, restored: 0 };
  const edited = new Set<string>();
  if (!Array.isArray(revisions)) return { ...facts, edited: [] };
  const counted = new Set<string>();
  for (const revision of revisions) {
    const fileId = readProperty(revision, 'fileId');
    if (typeof fileId !== 'string') continue;
    if (readProperty(readProperty(revision, 'content'), 'kind') !== 'markdown')
      continue;
    const parents = readProperty(revision, 'parents');
    const first =
      Array.isArray(parents) &&
      parents.length === 0 &&
      readProperty(heads, fileId) === null;
    if (readProperty(revision, 'deleted') === true) {
      if (!counted.has(`trash:${fileId}`)) facts.trashed += 1;
      counted.add(`trash:${fileId}`);
    } else if (first) {
      if (!counted.has(`new:${fileId}`)) facts.created += 1;
      counted.add(`new:${fileId}`);
    } else if (isSet(readProperty(revision, 'restoredFrom'))) {
      const isFromTrash =
        Array.isArray(parents) &&
        parents.includes(readProperty(revision, 'restoredFrom'));
      if (!isFromTrash) facts.restored += 1;
    } else edited.add(fileId);
  }
  return { ...facts, edited: [...edited] };
}

/** Whether an accepted revision is the first one of its note. */
function isNewNote(answer: unknown): boolean {
  const parents = readProperty(readProperty(answer, 'revision'), 'parents');
  return Array.isArray(parents) && parents.length === 0;
}

function repeat(
  count: number,
  request: CaptureRequest,
): readonly CaptureRequest[] {
  return Array.from(
    { length: Math.min(count, maxEventsPerChangeset) },
    () => request,
  );
}

/**
 * The events of one successful operation, apart from `note.edited`, which
 * the observer limits per note and hour.
 */
export function operationEvents(
  id: OperationId,
  facts: OperationFacts,
): readonly CaptureRequest[] {
  const { client, body, answer } = facts;
  switch (id) {
    case 'createWorkspace':
      // A lost workspace that the app makes again is not a new one.
      if (readProperty(body, 'workspaceId') !== undefined) return [];
      return [{ name: 'workspace.created', properties: {} }];
    case 'createWorkspaceInvites': {
      const role = inviteRole(readProperty(body, 'role'));
      return role === null
        ? []
        : repeat(madeInvitations(answer), {
            name: 'workspace.member_invited',
            properties: { role },
          });
    }
    case 'acceptWorkspaceInvite': {
      const role = inviteRole(readProperty(answer, 'role'));
      return role === null
        ? []
        : [{ name: 'workspace.member_joined', properties: { role } }];
    }
    case 'createTask': {
      const reminders = readProperty(body, 'reminders');
      return [
        {
          name: 'task.created',
          properties: {
            client,
            has_due: isSet(readProperty(body, 'due')),
            has_assignee: isSet(readProperty(body, 'assigneeId')),
          },
        },
        ...(Array.isArray(reminders) && reminders.length > 0
          ? [{ name: 'reminder.scheduled', properties: {} } as const]
          : []),
      ];
    }
    case 'completeTask':
      return [{ name: 'task.completed', properties: { client } }];
    case 'createPublishedLink':
      return [
        {
          name: 'note.published',
          properties: {
            client,
            password: isSet(readProperty(body, 'password')),
          },
        },
      ];
    case 'createApiKey':
      return [{ name: 'api_key.created', properties: {} }];
    case 'exportNote':
      return [{ name: 'export.started', properties: { scope: 'note' } }];
    case 'exportWorkspace':
      return [{ name: 'export.started', properties: { scope: 'workspace' } }];
    case 'completeWorkspaceImport': {
      const notes = readProperty(answer, 'notes');
      return [
        {
          name: 'import.completed',
          properties: {
            notes: countBucket(typeof notes === 'number' ? notes : 0),
          },
        },
      ];
    }
    case 'uploadAttachment': {
      const size = readProperty(answer, 'size');
      return [
        {
          name: 'attachment.uploaded',
          properties: {
            kind: attachmentKind(readProperty(answer, 'mediaType')),
            size: sizeBucket(typeof size === 'number' ? size : 0),
          },
        },
      ];
    }
    case 'restoreRevision':
      return [{ name: 'history.restored', properties: {} }];
    case 'createFile':
      return [
        {
          name: 'note.created',
          properties: { origin: noteSource(client) },
        },
      ];
    case 'appendToDailyNote':
      return isNewNote(answer)
        ? [
            {
              name: 'note.created',
              properties: { origin: noteSource(client) },
            },
          ]
        : [];
    case 'deleteFile':
      return [{ name: 'note.trashed', properties: { client } }];
    case 'commitChangeset': {
      const changes = changesetFacts(body);
      return [
        ...repeat(changes.created, {
          name: 'note.created',
          properties: { origin: noteSource(client) },
        }),
        ...repeat(changes.trashed, {
          name: 'note.trashed',
          properties: { client },
        }),
        ...repeat(changes.restored, {
          name: 'history.restored',
          properties: {},
        }),
      ];
    }
    default:
      return [];
  }
}

/**
 * The id that makes a retry of one accepted mutation the same mutation.
 * A client sends the same `mutationId` again when it did not see the first
 * answer, and the server answers the stored outcome. Events with this key
 * get one outgoing id, so a replay counts once.
 */
export function mutationKey(body: unknown): string | null {
  const id = readProperty(body, 'mutationId');
  return typeof id === 'string' && id !== '' ? id : null;
}

/** The notes that an operation changed, for `note.edited`. */
export function editedNotes(id: OperationId, facts: OperationFacts): string[] {
  if (id === 'commitChangeset')
    return changesetFacts(facts.body).edited.slice(0, maxEventsPerChangeset);
  if (id === 'updateFile' || id === 'appendToNote') {
    const fileId = readProperty(facts.params, 'fileId');
    return typeof fileId === 'string' ? [fileId] : [];
  }
  if (id === 'appendToDailyNote' && !isNewNote(facts.answer)) {
    const revision = readProperty(facts.answer, 'revision');
    const fileId = readProperty(revision, 'fileId');
    return typeof fileId === 'string' ? [fileId] : [];
  }
  return [];
}
