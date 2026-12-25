import { requestDigest } from '@tidynotebook/core';
import { createDocumentService } from '@tidynotebook/storage-server';
import { toolMutationId } from './mutation-id.ts';
import {
  fits,
  idSchema,
  noteProperties,
  objectSchema,
  record,
  rows,
  text,
  ToolFailure,
} from './read-support.ts';
import { notePath } from './note-path.ts';
import type { ContractCall, McpTool, ToolContext } from './registry.ts';
import {
  accepted,
  currentNote,
  maxWriteTextUnits,
  newNoteDocument,
  refusal,
  restoreDeletedNote,
  writeContract,
  writeTool,
} from './write-tools.ts';

const documents = createDocumentService();
const pathSchema = { ...noteProperties.path, pattern: '\\.md$' };
const identity = { fileId: idSchema, version: idSchema };
const identityKeys = ['fileId', 'version'];
const resultItem = objectSchema(
  {
    ...noteProperties,
    version: idSchema,
    changed: { type: 'boolean' },
    deleted: { type: 'boolean' },
  },
  ['workspaceId', 'fileId', 'version', 'changed', 'deleted'],
);
const batchResult = objectSchema(
  {
    results: {
      type: 'array',
      items: objectSchema(
        {
          index: { type: 'integer' },
          note: resultItem,
          error: { type: 'string' },
        },
        ['index'],
      ),
    },
    pathsOmitted: { type: 'boolean' },
  },
  ['results'],
);

type BatchResult = {
  index: number;
  note?: Record<string, unknown>;
  error?: string;
};

function batchReply(results: BatchResult[]) {
  if (fits({ results })) return { results };
  return {
    results: results.map((row) => {
      if (!row.note) return row;
      const { path: _path, name: _name, ...note } = row.note;
      return { ...row, note };
    }),
    pathsOmitted: true,
  };
}

const itemPath = (index: number) => `items[${String(index)}].path`;

function movedPath(
  item: Record<string, unknown>,
  source: string,
  folder: unknown,
  index: number,
) {
  const filename = source.slice(source.lastIndexOf('/') + 1);
  const destination =
    typeof item.path === 'string'
      ? item.path
      : typeof folder === 'string'
        ? folder === ''
          ? filename
          : `${folder}/${filename}`
        : null;
  if (destination === null)
    throw new ToolFailure(
      'Give a folder for the batch or a path for each note.',
    );
  return notePath(
    destination,
    typeof item.path === 'string' ? itemPath(index) : 'folder',
  );
}

type BatchNote = {
  input: Record<string, unknown>;
  fileId: string;
  revisionId: string;
  index: number;
};

function newNoteRevision(
  { input, fileId, revisionId, index }: BatchNote,
  clientTime: string,
) {
  return {
    revisionId,
    fileId,
    parents: [],
    path: notePath(text(input, 'path'), itemPath(index)),
    deleted: false,
    clientTime,
    content: {
      kind: 'markdown',
      document: newNoteDocument(text(input, 'text')),
    },
  };
}

async function restoreNotes(
  notes: readonly BatchNote[],
  workspaceId: string,
  call: ContractCall,
) {
  const results = [];
  for (const { input, revisionId, index } of notes) {
    try {
      const note = await restoreDeletedNote(
        { workspaceId, ...input },
        call,
        revisionId,
      );
      results.push({ index, note });
    } catch (error) {
      if (!(error instanceof ToolFailure)) throw error;
      results.push({ index, error: error.message });
    }
  }
  return batchReply(results);
}

/** Whether one note has a folder in the place of its new path. */
function movesToFolder(input: unknown): input is Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input))
    return false;
  const { folder, path, items, fileId } = record(input);
  return (
    folder !== undefined &&
    path === undefined &&
    items === undefined &&
    typeof fileId === 'string'
  );
}

function folderProblem({
  folder,
  version,
}: Record<string, unknown>): string | null {
  if (typeof version !== 'string')
    return 'Give version. Use the version from your last read of the note.';
  if (folder === '')
    return 'Give path in place of folder to move one note to the top level, such as Note.md.';
  if (typeof folder === 'string' && /\.md$/i.test(folder))
    return 'folder is only the folder. Give the complete new path of the note as path.';
  return null;
}

async function moveToFolder(
  batch: McpTool,
  input: Record<string, unknown>,
  context: ToolContext,
) {
  const problem = folderProblem(input);
  if (problem !== null) return refusal(problem);
  const { fileId, version, ...rest } = input;
  return batch.run({ ...rest, items: [{ fileId, version }] }, context);
}

function hasItems(input: unknown): boolean {
  return (
    input !== null && typeof input === 'object' && Object.hasOwn(input, 'items')
  );
}

export function withNoteBatch(tool: McpTool): McpTool {
  const name = tool.definition.name;
  const create = name === 'create_note';
  const move = name === 'move_note';
  if (!create && !move && name !== 'delete_note') return tool;
  const singleResult = tool.definition.outputSchema;
  if (singleResult === undefined)
    throw new Error('A note write needs an output schema.');
  const items = create
    ? objectSchema(
        {
          path: pathSchema,
          text: { type: 'string', maxLength: maxWriteTextUnits },
        },
        ['path', 'text'],
      )
    : objectSchema(
        { ...identity, ...(move ? { path: pathSchema } : {}) },
        identityKeys,
      );
  const batchInput = objectSchema(
    {
      workspaceId: idSchema,
      items: { type: 'array', minItems: 1, maxItems: 20, items },
      ...(create ? { requestId: idSchema } : {}),
      ...(move ? { folder: { type: 'string', maxLength: 1024 } } : {}),
      ...(!create && !move ? { action: { enum: ['trash', 'restore'] } } : {}),
    },
    create ? ['workspaceId', 'items', 'requestId'] : ['workspaceId', 'items'],
  );
  const batch = writeTool(
    { ...tool.definition, inputSchema: batchInput, outputSchema: batchResult },
    [
      'getFile',
      'getMutationReceipt',
      'getRevision',
      'commitChangeset',
      ...(!create && !move ? (['restoreFile'] as const) : []),
    ],
    async (input, call, grantId) => {
      const workspaceId = text(input, 'workspaceId');
      const action = create
        ? 'create'
        : move
          ? 'move'
          : input.action === 'restore'
            ? 'restore'
            : 'trash';
      const entries = rows(input, 'items');
      const bodyIdentity = {
        workspaceId,
        action,
        items: entries,
        folder: input.folder ?? null,
        requestId: input.requestId ?? null,
      };
      const digest = await requestDigest(
        'mcp:note-batch:receipt-probe',
        {},
        bodyIdentity,
      );
      const mutationId = toolMutationId(
        grantId,
        `${name}:batch`,
        create ? { workspaceId, requestId: input.requestId } : { digest },
      );
      const notes = entries.map((entry, index): BatchNote => ({
        input: entry,
        index,
        fileId: create
          ? toolMutationId(grantId, 'create_note:batch-file', {
              mutationId,
              index,
            })
          : text(entry, 'fileId'),
        revisionId: toolMutationId(grantId, `${name}:batch-revision`, {
          digest,
          index,
        }),
      }));
      if (new Set(notes.map(({ fileId }) => fileId)).size !== notes.length)
        throw new ToolFailure('Give each note only once in the batch.');
      if (action === 'restore') return restoreNotes(notes, workspaceId, call);

      async function replay() {
        const receipt = await writeContract(call, 'getMutationReceipt', {
          params: { workspaceId, mutationId },
          query: { digest },
        });
        if (receipt.status === 'absent') return null;
        const results = [];
        for (const { revisionId, fileId, input: item, index } of notes) {
          const result = await call('getRevision', {
            params: { workspaceId, revisionId },
            query: { content: 'text' },
          });
          if (result.status === 200) {
            const revision = record(result.body);
            if (
              revision.fileId === fileId &&
              revision.kind === 'note' &&
              revision.deleted === (action === 'trash')
            ) {
              results.push({
                index,
                note: accepted(workspaceId, { revision }),
              });
              continue;
            }
          }
          if (action === 'move') {
            const before = await call('getRevision', {
              params: { workspaceId, revisionId: text(item, 'version') },
              query: { content: 'text' },
            });
            if (before.status === 200) {
              const revision = record(before.body);
              const path = text(revision, 'path');
              if (
                revision.fileId === fileId &&
                revision.deleted === false &&
                path === movedPath(item, path, input.folder, index)
              ) {
                results.push({
                  index,
                  note: {
                    ...accepted(workspaceId, { revision }),
                    changed: false,
                  },
                });
                continue;
              }
            }
          }
          throw new ToolFailure(
            'The batch ID was already used or the saved result is unavailable. Read the notes before starting another batch.',
          );
        }
        return batchReply(results);
      }

      const earlier = await replay();
      if (earlier !== null) return earlier;
      try {
        const clientTime = new Date().toISOString();
        const revisions = [];
        const results = [];
        const expectedHeads: Record<string, string | null> = {};
        for (const note of notes) {
          const { input: item, fileId, revisionId, index } = note;
          if (create) {
            expectedHeads[fileId] = null;
            revisions.push(newNoteRevision(note, clientTime));
            continue;
          }
          const head = await currentNote({ workspaceId, ...item }, call);
          const version = text(item, 'version');
          const oldPath = text(head.file, 'path');
          const path = move
            ? movedPath(item, oldPath, input.folder, index)
            : oldPath;
          if (move && path === oldPath) {
            results.push({
              index,
              note: {
                ...accepted(workspaceId, {
                  revision: { ...head.head, fileId, path },
                }),
                changed: false,
              },
            });
            continue;
          }
          expectedHeads[fileId] = version;
          revisions.push({
            revisionId,
            fileId,
            parents: [version],
            path,
            deleted: action === 'trash',
            clientTime,
            content: {
              kind: 'markdown',
              document: {
                update: null,
                epoch: head.epoch,
                observed: Buffer.from(documents.observe(head.bytes)).toString(
                  'base64',
                ),
              },
            },
          });
        }
        if (revisions.length) {
          const saved = await writeContract(call, 'commitChangeset', {
            params: { workspaceId },
            body: {
              mutationId,
              deviceId: 'mcp',
              strictHeads: true,
              expectedHeads,
              revisions,
            },
          });
          const byFile = new Map(
            rows(saved, 'revisions').map((revision) => [
              text(revision, 'fileId'),
              revision,
            ]),
          );
          for (const { index, fileId } of notes) {
            if (!Object.hasOwn(expectedHeads, fileId)) continue;
            results.push({
              index,
              note: accepted(workspaceId, { revision: byFile.get(fileId) }),
            });
          }
        }
        return batchReply(
          results.sort((left, right) => left.index - right.index),
        );
      } catch (error) {
        if (!(error instanceof ToolFailure)) throw error;
        const saved = await replay();
        if (saved !== null) return saved;
        throw error;
      }
    },
  );
  return {
    ...tool,
    operations: [...new Set([...tool.operations, ...batch.operations])],
    definition: {
      ...tool.definition,
      description: `${tool.definition.description ?? ''} For up to 20 notes, give workspaceId and items.${create ? ' Give one requestId UUID for the batch.' : move ? ' Give a folder for all notes or a path for each note.' : ' Set action on the batch to restore its notes.'}`,
      inputSchema: {
        type: 'object',
        oneOf: [tool.definition.inputSchema, batchInput],
      },
      outputSchema: { type: 'object', oneOf: [singleResult, batchResult] },
    },
    run: (given, context) =>
      move && movesToFolder(given)
        ? moveToFolder(batch, given, context)
        : (hasItems(given) ? batch : tool).run(given, context),
  };
}
