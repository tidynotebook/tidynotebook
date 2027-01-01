/** The four write mappings of plan 022, through the contract as the grant actor. */
import {
  dailyNoteOperations,
  dailyNoteTarget,
  dailyNoteText,
  dailyTargetSchema,
  findDailyNote,
  readZone,
} from './daily-note.ts';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { compileSchema, type OperationId } from '@tidynotebook/api-contract';
import {
  isTemplatePath,
  newNoteTemplateText,
  requestDigest,
  type DomainErrorCode,
} from '@tidynotebook/core';
import {
  mapRelativeReferences,
  MarkdownLimitError,
  portableRelativePath,
} from '@tidynotebook/markdown';
import type { CallToolResult, Tool } from '@modelcontextprotocol/server';
import { createDocumentService } from '@tidynotebook/storage-server';
import { toolMutationId } from './mutation-id.ts';
import { noteTitles } from '../plugins/note-problems.ts';
import { closestLines, hintList, linesWith } from './note-hints.ts';
import { notePath } from './note-path.ts';
import { NoteStateFailure } from './note-sections.ts';
import type { ContractCall, ContractInput, McpTool } from './registry.ts';
import {
  fits,
  idSchema,
  noteIdentity,
  noteProperties,
  noteRequired,
  objectSchema,
  record,
  refusedInput,
  rows,
  result,
  text,
  ToolFailure,
  toolTitle,
} from './read-support.ts';

const documents = createDocumentService();
export const maxWriteTextUnits = 1024 * 1024;
const textSchema = { type: 'string', maxLength: maxWriteTextUnits };
const pathSchema = { ...noteProperties.path, pattern: '\\.md$' };
const noteInput = {
  workspaceId: idSchema,
  fileId: idSchema,
  version: idSchema,
};
const noteKeys = ['workspaceId', 'fileId', 'version'];
const writeOutput = objectSchema(
  {
    ...noteProperties,
    version: idSchema,
    deleted: { type: 'boolean' },
    changed: { type: 'boolean' },
  },
  [...noteRequired, 'version', 'deleted', 'changed'],
);
const readAgain =
  'The note changed. Read the note again and try the change again.';

const conflicts = new Map<unknown, string>([
  [
    'path_conflict',
    'A note already uses this path. Choose another path, or read that note and edit it.',
  ],
  [
    'in_trash',
    'This note is in Trash, so nothing was changed. If the person wants it back, restore it with delete_note and action restore before you write to it.',
  ],
]);

/** The cause of a refused text, in the words that the web shows for it. */
function refusedText(body: unknown): string {
  const refusal = record(body).noteRefusal;
  const cause = Object.entries(noteTitles).find(([code]) => code === refusal);
  return cause === undefined
    ? 'The change is not valid. Check the input and try again.'
    : `${cause[1]} Nothing was changed.`;
}

/** Map only safe status words. Never pass a contract or engine error to a client. */
export async function writeContract(
  call: ContractCall,
  id: OperationId,
  input: ContractInput,
) {
  const answer = await call(id, input);
  if (answer.status !== (id === 'createFile' ? 201 : 200)) {
    throw new ToolFailure(
      answer.status === 412
        ? readAgain
        : answer.status === 423
          ? 'This account is locked. Open the application to unlock it.'
          : record(answer.body).code === 'read_only_folder'
            ? 'Apps can only read this folder, so nothing was changed. The person can change this for the folder in the application.'
            : answer.status === 401 || answer.status === 403
              ? 'This account cannot change these notes. Check access in the application.'
              : answer.status === 404 || answer.status === 410
                ? 'The note or workspace is not available. Read the list and try again. If the note is in Trash, list_notes with trash set to true shows it.'
                : answer.status === 409
                  ? (conflicts.get(record(answer.body).code) ??
                    'The change conflicts with a note. Read the note list and choose another path or read the note again.')
                  : answer.status === 413
                    ? 'The text is too large. Use less text and try again.'
                    : answer.status === 400 ||
                        answer.status === 422 ||
                        answer.status === 428
                      ? refusedText(answer.body)
                      : 'The server cannot change the note. Try again later.',
    );
  }
  return record(answer.body);
}
function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}
function ids() {
  return {
    revisionId: randomUUID(),
    mutationId: randomUUID(),
    deviceId: 'mcp',
  };
}
export function accepted(workspaceId: string, answer: Record<string, unknown>) {
  const revision = record(answer.revision);
  if (typeof revision.deleted !== 'boolean')
    throw new Error('The revision state is missing.');
  return {
    ...noteIdentity(workspaceId, revision),
    version: text(revision, 'revisionId'),
    deleted: revision.deleted,
    changed: true,
  };
}
export async function currentNote(
  input: Record<string, unknown>,
  call: ContractCall,
) {
  const workspaceId = text(input, 'workspaceId');
  const params = { workspaceId, fileId: text(input, 'fileId') };
  const file = await writeContract(call, 'getFile', { params });
  const head = record(file.head);
  if (text(head, 'revisionId') !== text(input, 'version'))
    throw new ToolFailure(readAgain);
  if (file.kind !== 'note' || head.kind !== 'note' || head.deleted !== false)
    throw new ToolFailure(
      'This file is not a live note. Read the note list and choose a note.',
    );
  const epoch = head.epoch;
  if (typeof epoch !== 'number' || !Number.isSafeInteger(epoch) || epoch < 1)
    throw new Error('The document generation is missing.');
  const bytes = Buffer.from(text(head, 'document'), 'base64');
  const source = documentText(bytes);
  if (source !== text(head, 'text'))
    throw new Error('The document and text do not match.');
  return { params, file, head, epoch, bytes, source };
}
function unchanged(
  workspaceId: string,
  file: Record<string, unknown>,
  head: Record<string, unknown>,
) {
  return {
    ...noteIdentity(workspaceId, file),
    version: text(head, 'revisionId'),
    deleted: false,
    changed: false,
  };
}

export function refusal(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

export function writeTool(
  definition: Tool,
  operations: readonly OperationId[],
  run: (
    input: Record<string, unknown>,
    call: ContractCall,
    grantId?: string,
  ) => Promise<Record<string, unknown>>,
  scope: 'notes:write' | 'tasks:write' = 'notes:write',
  invalidInput?: string,
  /** A wider input than the definition says, for what models send anyway. */
  acceptedInput: Tool['inputSchema'] = definition.inputSchema,
): McpTool {
  const outputSchema: NonNullable<Tool['outputSchema']> =
    definition.outputSchema ?? writeOutput;
  const validateInput = compileSchema<Record<string, unknown>>(acceptedInput);
  const { $schema, ...schema } = outputSchema;
  const validateOutput = compileSchema<Record<string, unknown>>({
    ...schema,
    ...($schema === undefined ? {} : { $schema }),
  });
  const title = definition.title ?? toolTitle(definition.name);
  return {
    definition: {
      ...definition,
      title,
      outputSchema,
      annotations: {
        title,
        readOnlyHint: false,
        destructiveHint: definition.annotations?.destructiveHint ?? false,
        idempotentHint: definition.annotations?.idempotentHint ?? true,
        openWorldHint: definition.annotations?.openWorldHint ?? false,
      },
    },
    scope,
    operations,
    run: async (input, context) => {
      try {
        if (!validateInput(input))
          throw new ToolFailure(
            refusedInput(acceptedInput, input, invalidInput),
          );
        const body = await run(input, context.call, context.grantId);
        if (!validateOutput(body) || !fits(body))
          throw new Error('The tool answer is not valid.');
        return result(body);
      } catch (error) {
        return refusal(
          error instanceof ToolFailure
            ? error.message
            : scope === 'tasks:write'
              ? 'The server cannot change the task. Try again later.'
              : 'The server cannot change the note. Try again later.',
        );
      }
    },
  };
}

/** The text of a stored document, or the refusal of one that needs too much. */
export function documentText(bytes: Uint8Array): string {
  const read = documents.readText(bytes);
  if (read.ok) return read.value;
  throw new NoteStateFailure(unsavedText(read.error.code));
}

/** What a tool says when the text of a note cannot be saved. */
export function unsavedText(code: DomainErrorCode): string {
  return code === 'document_too_complex'
    ? 'The note has too many changes to join in one save. Keep the text as a new note.'
    : 'The text cannot be saved. Use less text or check its characters and try again.';
}

export function newNoteDocument(sourceText: string) {
  const source = documents.start('');
  const written = documents.replaceText(source, sourceText);
  if (!written.ok) throw new ToolFailure(unsavedText(written.error.code));
  return {
    update: base64(
      documents.delta(written.value.bytes, documents.stateVector(source)),
    ),
    epoch: 1,
    observed: base64(documents.observe(source)),
  };
}

/** Overlapping matches count too, because each of them can be the wrong one. */
export function exactMatch(
  source: string,
  wanted: string,
  field: 'anchor' | 'oldText',
): number {
  const at = source.indexOf(wanted);
  if (at < 0) {
    const closest = closestLines(source, wanted);
    throw new ToolFailure(
      `The ${field} is not in the note. ${closest.length === 0 ? 'Read the note and copy the text exactly.' : `Copy the text exactly. The closest lines are ${hintList(closest)}.`}`,
    );
  }
  if (source.indexOf(wanted, at + 1) >= 0) {
    const lines = linesWith(source, wanted, 5);
    throw new ToolFailure(
      `The ${field} occurs more than once. Use longer text that occurs once.${lines.length === 0 ? '' : ` It is in lines such as ${hintList(lines)}.`}`,
    );
  }
  return at;
}

async function createNoteAt(
  call: ContractCall,
  workspaceId: string,
  path: string,
  sourceText: string,
  reread?: () => ReturnType<typeof findDailyNote>,
) {
  const answer = await call('createFile', {
    params: { workspaceId },
    body: {
      ...ids(),
      fileId: randomUUID(),
      path,
      document: newNoteDocument(sourceText),
    },
  });
  if (
    reread !== undefined &&
    answer.status === 409 &&
    record(answer.body).code === 'path_conflict'
  ) {
    const existing = await reread();
    if (existing !== null) return existing;
  }
  return accepted(
    workspaceId,
    await writeContract(async () => answer, 'createFile', {}),
  );
}

async function openDailyNote(
  call: ContractCall,
  workspaceId: string,
  selector: unknown,
) {
  const target = await dailyNoteTarget(call, workspaceId, selector);
  const find = () => findDailyNote(call, workspaceId, target.path);
  const existing = await find();
  if (existing !== null) return existing;
  const source = await dailyNoteText(call, workspaceId, target);
  return createNoteAt(call, workspaceId, target.path, source, find);
}

const createNote = writeTool(
  {
    name: 'create_note',
    description:
      'Create a note in workspaceId at a free path. Give text, templateFileId to fill a named template, or copyFromFileId to copy saved text and links. Pass daily instead of path to open or create a daily note. An empty daily object uses today. A published folder link can expose the new note. Reports a path conflict without replacing an existing note.',
    inputSchema: {
      type: 'object',
      oneOf: [
        objectSchema(
          { workspaceId: idSchema, path: pathSchema, text: textSchema },
          ['workspaceId', 'path', 'text'],
        ),
        objectSchema(
          { workspaceId: idSchema, path: pathSchema, templateFileId: idSchema },
          ['workspaceId', 'path', 'templateFileId'],
        ),
        objectSchema(
          { workspaceId: idSchema, path: pathSchema, copyFromFileId: idSchema },
          ['workspaceId', 'path', 'copyFromFileId'],
        ),
        objectSchema({ workspaceId: idSchema, daily: dailyTargetSchema }, [
          'workspaceId',
          'daily',
        ]),
      ],
    },
    annotations: {
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  [...dailyNoteOperations, 'getTemplateSettings'],
  async (input, call) => {
    const workspaceId = text(input, 'workspaceId');
    if (input.daily !== undefined)
      return openDailyNote(call, workspaceId, input.daily);
    const path = notePath(text(input, 'path'));
    if (typeof input.text === 'string')
      return createNoteAt(call, workspaceId, path, input.text);
    const template = typeof input.templateFileId === 'string';
    const fileId = template
      ? text(input, 'templateFileId')
      : text(input, 'copyFromFileId');
    const file = await writeContract(call, 'getFile', {
      params: { workspaceId, fileId },
      query: { content: 'text' },
    });
    if (file.kind !== 'note' || file.head === null)
      throw new ToolFailure('Select a live note to use as the source.');
    const from = text(file, 'path');
    let source = text(record(file.head), 'text');
    if (template) {
      const settings = await writeContract(call, 'getTemplateSettings', {
        params: { workspaceId },
      });
      if (!isTemplatePath(from, text(settings, 'folder')))
        throw new ToolFailure(
          'Select a template from list_notes with mode templates.',
        );
      source = newNoteTemplateText(
        source,
        path,
        new Date(),
        undefined,
        await readZone(call),
      );
    }
    if (
      from.slice(0, from.lastIndexOf('/') + 1) !==
      path.slice(0, path.lastIndexOf('/') + 1)
    ) {
      try {
        source = mapRelativeReferences(
          source,
          from,
          (target, fragment) => portableRelativePath(path, target) + fragment,
        ).text;
      } catch (error) {
        if (error instanceof MarkdownLimitError)
          throw new ToolFailure(
            'There are too many links to move safely. Choose a path in the source folder.',
          );
        throw error;
      }
    }
    return createNoteAt(call, workspaceId, path, source);
  },
  'notes:write',
  'Give workspaceId and path with one of text, templateFileId or copyFromFileId, or give workspaceId and daily.',
);
async function restoreTarget(
  call: ContractCall,
  params: { workspaceId: string; fileId: string },
  revisionId: string,
  deleted: boolean,
) {
  const target = await writeContract(call, 'getRevision', {
    params: { workspaceId: params.workspaceId, revisionId },
    query: { content: 'text' },
  });
  if (
    target.fileId !== params.fileId ||
    target.kind !== 'note' ||
    target.deleted !== deleted
  )
    throw new ToolFailure(
      deleted
        ? 'Use the deleted version of this note from list_notes with trash set to true.'
        : 'Use a saved version of this note from list_note_history.',
    );
}

export async function restoreDeletedNote(
  input: Record<string, unknown>,
  call: ContractCall,
  mutationId?: string,
) {
  const params = {
    workspaceId: text(input, 'workspaceId'),
    fileId: text(input, 'fileId'),
  };
  const expectedHead = text(input, 'version');
  await restoreTarget(call, params, expectedHead, true);
  return accepted(
    params.workspaceId,
    await writeContract(call, 'restoreFile', {
      params,
      body: {
        ...(mutationId === undefined
          ? { ...ids(), clientTime: new Date().toISOString() }
          : { mutationId, revisionId: mutationId, deviceId: 'mcp' }),
        expectedHead,
      },
    }),
  );
}

async function restoreNoteVersion(
  head: Awaited<ReturnType<typeof currentNote>>,
  targetRevisionId: string,
  call: ContractCall,
) {
  const expectedHead = text(head.head, 'revisionId');
  if (expectedHead === targetRevisionId)
    return unchanged(head.params.workspaceId, head.file, head.head);
  await restoreTarget(call, head.params, targetRevisionId, false);
  const answer = await writeContract(call, 'restoreRevision', {
    params: head.params,
    body: {
      ...ids(),
      expectedHead,
      targetRevisionId,
      path: text(head.file, 'path'),
      clientTime: new Date().toISOString(),
      message: null,
    },
  });
  return accepted(head.params.workspaceId, {
    revision: rows(answer, 'revisions')[0],
  });
}

const editNote = writeTool(
  {
    name: 'edit_note',
    description:
      'Edit a note by workspaceId, fileId and version. Supply text for a whole replacement, or oldText and newText for one exact match. Use restoreVersion to restore earlier text at the current path. To restore from Trash, set restoreFromTrash to true and supply the deleted version. Published links can expose changed or restored text. Reports a stale version or a failed text match.',
    inputSchema: {
      type: 'object',
      oneOf: [
        objectSchema({ ...noteInput, restoreVersion: idSchema }, [
          ...noteKeys,
          'restoreVersion',
        ]),
        objectSchema({ ...noteInput, restoreFromTrash: { const: true } }, [
          ...noteKeys,
          'restoreFromTrash',
        ]),
        objectSchema({ ...noteInput, text: textSchema }, [...noteKeys, 'text']),
        objectSchema(
          {
            ...noteInput,
            oldText: { ...textSchema, minLength: 1 },
            newText: textSchema,
          },
          [...noteKeys, 'oldText', 'newText'],
        ),
      ],
    },
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  ['getFile', 'updateFile', 'getRevision', 'restoreFile', 'restoreRevision'],
  async (input, call) => {
    if (input.restoreFromTrash === true) return restoreDeletedNote(input, call);
    const head = await currentNote(input, call);
    if (typeof input.restoreVersion === 'string')
      return restoreNoteVersion(head, input.restoreVersion, call);
    let next: string;
    if (typeof input.text === 'string') next = input.text;
    else {
      const oldText = text(input, 'oldText');
      const at = exactMatch(head.source, oldText, 'oldText');
      next =
        head.source.slice(0, at) +
        text(input, 'newText') +
        head.source.slice(at + oldText.length);
    }
    if (next === head.source)
      return unchanged(head.params.workspaceId, head.file, head.head);
    const written = documents.replaceText(head.bytes, next);
    if (!written.ok) throw new ToolFailure(unsavedText(written.error.code));
    return accepted(
      head.params.workspaceId,
      await writeContract(call, 'updateFile', {
        params: head.params,
        expectedVersion: text(input, 'version'),
        body: {
          ...ids(),
          document: {
            update: base64(
              documents.delta(
                written.value.bytes,
                documents.stateVector(head.bytes),
              ),
            ),
            epoch: head.epoch,
            observed: base64(documents.observe(head.bytes)),
          },
        },
      }),
    );
  },
);
const moveNote = writeTool(
  {
    name: 'move_note',
    description:
      'Move or rename a note by workspaceId, fileId and current version. Give the destination path. This can add the note to or remove it from a published folder link. When the last notes leave a published folder, its link can go with them to the new folder. Reports an occupied path without overwriting a note.',
    inputSchema: objectSchema({ ...noteInput, path: pathSchema }, [
      ...noteKeys,
      'path',
    ]),
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  ['getFile', 'updateFile'],
  async (input, call) => {
    const head = await currentNote(input, call);
    const path = notePath(text(input, 'path'));
    if (path === text(head.file, 'path'))
      return unchanged(head.params.workspaceId, head.file, head.head);
    return accepted(
      head.params.workspaceId,
      await writeContract(call, 'updateFile', {
        params: head.params,
        expectedVersion: text(input, 'version'),
        body: { ...ids(), path },
      }),
    );
  },
);
async function moveNoteToTrash(
  input: Record<string, unknown>,
  call: ContractCall,
  mutation = ids(),
) {
  const head = await currentNote(input, call);
  return accepted(
    head.params.workspaceId,
    await writeContract(call, 'deleteFile', {
      params: head.params,
      expectedVersion: text(input, 'version'),
      body: {
        ...mutation,
        document: {
          update: null,
          epoch: head.epoch,
          observed: base64(documents.observe(head.bytes)),
        },
      },
    }),
  );
}
const trashNote = writeTool(
  {
    name: 'move_note_to_trash',
    description:
      'Move a note to recoverable Trash by workspaceId, fileId and current version. Existing published links cannot open the note while it is in Trash. Reports a stale version without moving the note.',
    inputSchema: objectSchema(noteInput, noteKeys),
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  ['getFile', 'deleteFile'],
  (input, call) => moveNoteToTrash(input, call),
);
const deleteNote = writeTool(
  {
    name: 'delete_note',
    title: 'Move a note to or from Trash',
    description:
      'Move a note to Trash by workspaceId, fileId and version. Set action to restore and supply the deleted version to bring it back. Published links can expose the restored note. Repeat the same input to retry a lost response. Reports a stale version without making the change.',
    inputSchema: objectSchema(
      { ...noteInput, action: { enum: ['trash', 'restore'] } },
      noteKeys,
    ),
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  ['getFile', 'deleteFile', 'getMutationReceipt', 'getRevision', 'restoreFile'],
  async (input, call, grantId) => {
    const action = input.action === 'restore' ? 'restore' : 'trash';
    const mutationId = toolMutationId(grantId, 'delete_note', {
      ...input,
      action,
    });
    if (action === 'restore')
      return restoreDeletedNote(input, call, mutationId);
    try {
      return await moveNoteToTrash(input, call, {
        mutationId,
        revisionId: mutationId,
        deviceId: 'mcp',
      });
    } catch (error) {
      if (!(error instanceof ToolFailure)) throw error;
      const workspaceId = text(input, 'workspaceId');
      // After deletion the full document is gone. A receipt proves the caller
      // can write and this mutation committed before we return its tombstone.
      const receipt = await call('getMutationReceipt', {
        params: { workspaceId, mutationId },
        query: {
          digest: await requestDigest(
            'mcp:delete_note:receipt-probe',
            {},
            input,
          ),
        },
      });
      if (
        receipt.status !== 200 ||
        record(receipt.body).status !== 'other_request'
      )
        throw error;
      const revision = await call('getRevision', {
        params: { workspaceId, revisionId: mutationId },
        query: { content: 'text' },
      });
      if (revision.status !== 200) throw error;
      const saved = record(revision.body);
      if (
        saved.fileId !== input.fileId ||
        saved.kind !== 'note' ||
        saved.deleted !== true ||
        !Array.isArray(saved.parents) ||
        !saved.parents.includes(input.version)
      )
        throw error;
      return accepted(workspaceId, { revision: saved });
    }
  },
);
export const writeTools: readonly McpTool[] = [
  createNote,
  editNote,
  moveNote,
  trashNote,
  deleteNote,
];
