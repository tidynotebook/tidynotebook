/** Receipt-safe incremental edits through the existing sync contract (design 027). */
import { createHash, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import {
  canonicalJson,
  requestDigest,
  type DocumentRangeEdit,
} from '@notesapp/core';
import { createDocumentService } from '@notesapp/storage-server';
import type { ContractCall, ContractAnswer } from './registry.ts';
import {
  fits,
  idSchema,
  objectSchema,
  record,
  rows,
  text,
  ToolFailure,
} from './read-support.ts';
import {
  headingSchema,
  noteSection,
  NoteStateFailure,
  noteSelections,
} from './note-sections.ts';
import { noteTextPageSchema, readNotePage } from './read-tools.ts';
import { dailyNoteOperations, dailyTargetSchema } from './daily-note.ts';
import {
  accepted,
  maxWriteTextUnits,
  openDailyNote,
  writeContract,
  writeTool,
} from './write-tools.ts';

const documents = createDocumentService();
export const maxPatchChanges = 100;
const textSchema = { type: 'string', maxLength: maxWriteTextUnits };
const anchorSchema = { ...textSchema, minLength: 1 };
const identity = { workspaceId: idSchema, fileId: idSchema, version: idSchema };
const identityKeys = ['workspaceId', 'fileId', 'version'];
const earlierMessage =
  'An earlier attempt made this change. Read the note for its current version. Do not send this change again.';
const outputSchema = {
  type: 'object' as const,
  oneOf: [
    objectSchema(
      {
        workspaceId: idSchema,
        fileId: idSchema,
        changed: { const: false },
        earlierAttempt: { const: true },
        message: { const: earlierMessage },
      },
      ['workspaceId', 'changed', 'earlierAttempt', 'message'],
    ),
    objectSchema(
      {
        ...identity,
        path: { type: 'string' },
        name: { type: 'string' },
        deleted: { const: false },
        changed: { const: true },
        headMoved: { type: 'boolean' },
        savedText: noteTextPageSchema,
        savedTextError: { type: 'string' },
      },
      [...identityKeys, 'path', 'name', 'deleted', 'changed', 'headMoved'],
    ),
  ],
};
function cannotSave(): never {
  throw new NoteStateFailure(
    'The text cannot be saved. Use less text or check its characters and try again.',
  );
}
/** RFC 9562 version 5, in a private namespace for MCP call identities. */
export function incrementalMutationId(
  grantId: string,
  name: string,
  input: Record<string, unknown>,
): string {
  const namespace = Buffer.from('6bb4a1578b02574097ab915e9672961c', 'hex');
  const bytes = createHash('sha1')
    .update(namespace)
    .update(canonicalJson({ grantId, name, input }))
    .digest()
    .subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
/** Reserved operation names cannot equal a commitChangeset request digest. */
export function incrementalProbe(
  name: string,
  input: Record<string, unknown>,
): Promise<string> {
  return requestDigest(`mcp:${name}:receipt-probe`, {}, input);
}
async function contractBody(
  id: 'getFile' | 'commitChangeset',
  answer: ContractAnswer,
) {
  if (
    [404, 410, 413].includes(answer.status) ||
    (id === 'commitChangeset' && answer.status === 422)
  ) {
    try {
      await writeContract(async () => answer, id, {});
    } catch (error) {
      if (error instanceof ToolFailure)
        throw new NoteStateFailure(error.message);
      throw error;
    }
  }
  return writeContract(async () => answer, id, {});
}
async function readHead(input: Record<string, unknown>, call: ContractCall) {
  const params = {
    workspaceId: text(input, 'workspaceId'),
    fileId: text(input, 'fileId'),
  };
  const file = await contractBody('getFile', await call('getFile', { params }));
  if (file.head === null)
    throw new NoteStateFailure(
      'The note is not available. Read the note list and choose a note.',
    );
  const head = record(file.head);
  if (file.kind !== 'note' || head.kind !== 'note' || head.deleted !== false)
    throw new NoteStateFailure(
      'This file is not a live note. Read the note list and choose a note.',
    );
  const epoch = head.epoch;
  if (typeof epoch !== 'number' || !Number.isSafeInteger(epoch) || epoch < 1)
    throw new Error('The document generation is missing.');
  const bytes = Buffer.from(text(head, 'document'), 'base64');
  const source = documents.readText(bytes);
  if (source !== text(head, 'text'))
    throw new Error('The document and text do not match.');
  return { file, head, epoch, bytes, source };
}
function exactOffset(source: string, anchor: string): number {
  const at = source.indexOf(anchor);
  if (at < 0)
    throw new NoteStateFailure(
      'The anchor is not in the note. Read the note again and choose text from the note.',
    );
  if (source.indexOf(anchor, at + 1) >= 0)
    throw new NoteStateFailure(
      'The anchor occurs more than once. Read the note again and choose text that occurs once.',
    );
  return at;
}
function appendRanges(
  input: Record<string, unknown>,
  source: string,
): DocumentRangeEdit[] {
  const offset =
    typeof input.heading === 'string'
      ? noteSection(source, input.heading, true).end
      : source.length;
  let value = text(input, 'text');
  if (offset > 0 && !/[\r\n]$/.test(source.slice(0, offset)))
    value = `\n${value}`;
  if (offset < source.length && !/[\r\n]$/.test(value)) value += '\n';
  return [{ offset, length: 0, text: value }];
}
function patchRanges(
  input: Record<string, unknown>,
  source: string,
): DocumentRangeEdit[] {
  const selection = noteSelections(source);
  return rows(input, 'changes').map((change) => {
    const operation = text(change, 'operation');
    const value = text(change, 'text');
    if (operation === 'insert_at_start')
      return { offset: 0, length: 0, text: value };
    if (operation === 'insert_at_end')
      return { offset: source.length, length: 0, text: value };
    if (operation === 'replace_section') {
      const { headingEnd, end } = selection.section(text(change, 'heading'));
      const newline =
        /^\r\n|^[\r\n]/.exec(source.slice(headingEnd))?.[0] ?? '\n';
      let body = newline + value;
      if (end < source.length && value !== '') {
        const trailing = /(?:\r\n|[\r\n])$/.exec(body);
        if (trailing === null) body += newline + newline;
        else if (!/[\r\n][\t ]*$/.test(body.slice(0, trailing.index)))
          body += newline;
      }
      return { offset: headingEnd, length: end - headingEnd, text: body };
    }
    if (operation === 'replace_table_row') {
      if (value.trim() === '' || /[\r\n]/.test(value))
        throw new NoteStateFailure(
          'Give the replacement table row as one line of Markdown.',
        );
      const { start, end } = selection.tableRow(
        text(change, 'firstCell'),
        typeof change.heading === 'string' ? change.heading : undefined,
      );
      return { offset: start, length: end - start, text: value };
    }
    const anchor = text(change, 'anchor');
    const at = exactOffset(source, anchor);
    return {
      offset: operation === 'insert_after' ? at + anchor.length : at,
      length: operation === 'replace' ? anchor.length : 0,
      text: value,
    };
  });
}
function incrementalTool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  ranges: (
    input: Record<string, unknown>,
    source: string,
  ) => DocumentRangeEdit[],
) {
  const replyOptions = { returnText: objectSchema({ heading: headingSchema }) };
  const inputSchema = {
    ...objectSchema(
      { ...identity, requestId: idSchema, ...replyOptions, ...properties },
      ['workspaceId', 'fileId', ...required],
    ),
    oneOf: [
      { properties: { version: idSchema }, required: ['version'] },
      { properties: { requestId: idSchema }, required: ['requestId'] },
    ],
  };
  const append = name === 'append_to_note';
  return writeTool(
    {
      name,
      description,
      inputSchema: append
        ? {
            type: 'object',
            oneOf: [
              inputSchema,
              objectSchema(
                {
                  workspaceId: idSchema,
                  daily: dailyTargetSchema,
                  requestId: idSchema,
                  ...replyOptions,
                  ...properties,
                },
                ['workspaceId', 'daily', 'requestId', ...required],
              ),
            ],
          }
        : inputSchema,
      outputSchema,
    },
    [
      'getMutationReceipt',
      'getFile',
      'commitChangeset',
      'getRevision',
      ...(append
        ? dailyNoteOperations.filter((operation) => operation !== 'getFile')
        : []),
    ],
    async (input, call, grantId) => {
      if (grantId === undefined)
        throw new Error('The grant identity is missing.');
      const workspaceId = text(input, 'workspaceId');
      let fileId = typeof input.fileId === 'string' ? input.fileId : undefined;
      const { returnText, ...edit } = input;
      const callIdentity =
        edit.requestId === undefined
          ? edit
          : {
              workspaceId,
              ...(fileId === undefined ? { daily: true } : { fileId }),
              requestId: edit.requestId,
            };
      const mutationId = incrementalMutationId(grantId, name, callIdentity);
      const probe = await incrementalProbe(name, edit);
      const earlier = {
        workspaceId,
        ...(fileId === undefined ? {} : { fileId }),
        changed: false,
        earlierAttempt: true,
        message: earlierMessage,
      };
      async function wasAccepted() {
        const receipt = await writeContract(call, 'getMutationReceipt', {
          params: { workspaceId, mutationId },
          query: { digest: probe },
        });
        if (
          !['absent', 'other_request', 'accepted'].includes(
            text(receipt, 'status'),
          )
        )
          throw new Error('The receipt state is missing.');
        return receipt.status !== 'absent';
      }
      async function withSavedText(
        saved: ReturnType<typeof accepted> & { headMoved: boolean },
      ) {
        if (returnText === undefined) return saved;
        try {
          const savedText = await readNotePage(
            {
              ...record(returnText),
              workspaceId,
              fileId: saved.fileId,
              version: saved.version,
            },
            call,
            (page) => fits({ ...saved, savedText: page }),
          );
          return { ...saved, savedText };
        } catch (error) {
          return {
            ...saved,
            savedTextError:
              error instanceof ToolFailure
                ? error.message
                : 'The change is saved. Use read_note with the returned version to read it.',
          };
        }
      }
      if (await wasAccepted()) return earlier;
      try {
        if (input.daily !== undefined) {
          const daily = await openDailyNote(call, workspaceId, input.daily, {
            mutationId,
            append: (source) => {
              const edit = ranges(input, source)[0];
              if (edit === undefined)
                throw new Error('The append range is missing.');
              return (
                source.slice(0, edit.offset) +
                edit.text +
                source.slice(edit.offset)
              );
            },
          });
          if (daily.changed)
            return withSavedText({ ...daily, headMoved: false });
          fileId = daily.fileId;
        }
        if (fileId === undefined)
          throw new Error('The file identifier is missing.');
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const head = await readHead({ ...input, fileId }, call);
          const edits = ranges(input, head.source);
          const written = documents.editRanges(head.bytes, edits);
          if (!written.ok) {
            if (written.error.code === 'invalid_content')
              throw new NoteStateFailure(
                'The changes overlap or split a character, or their text is not valid. Read the note again and use separate ranges and complete characters.',
              );
            cannotSave();
          }
          const version = text(head.head, 'revisionId');
          const answer = await call('commitChangeset', {
            params: { workspaceId },
            body: {
              mutationId,
              deviceId: 'mcp',
              expectedHeads: { [fileId]: version },
              revisions: [
                {
                  revisionId: randomUUID(),
                  fileId,
                  parents: [version],
                  path: text(head.file, 'path'),
                  deleted: false,
                  clientTime: new Date().toISOString(),
                  content: {
                    kind: 'markdown',
                    document: {
                      update: Buffer.from(
                        documents.delta(
                          written.value.bytes,
                          documents.stateVector(head.bytes),
                        ),
                      ).toString('base64'),
                      epoch: head.epoch,
                      observed: Buffer.from(
                        documents.observe(head.bytes),
                      ).toString('base64'),
                    },
                  },
                },
              ],
            },
          });
          if (answer.status === 409) {
            const code = record(answer.body).code;
            if (code === 'mutation_reused') return earlier;
            if (code === 'epoch_mismatch' && attempt === 0) continue;
          }
          const body = await contractBody('commitChangeset', answer);
          const revisions = rows(body, 'revisions');
          const revision = revisions[0];
          if (
            revision === undefined ||
            revisions.length !== 1 ||
            revision.fileId !== fileId ||
            revision.deleted !== false
          )
            throw new Error('The accepted revision is missing.');
          const saved = {
            ...accepted(workspaceId, { revision }),
            headMoved:
              (typeof input.version === 'string' &&
                version !== input.version) ||
              (Array.isArray(body.superseded) && body.superseded.length > 0),
          };
          return withSavedText(saved);
        }
        throw new Error('The bounded edit did not end.');
      } catch (error) {
        if (error instanceof NoteStateFailure && (await wasAccepted()))
          return earlier;
        throw error;
      }
    },
    'notes:write',
    name === 'patch_note'
      ? 'Give workspaceId, fileId, and either version or requestId. Put each operation and its fields inside the changes array.'
      : 'Give workspaceId and text. Pass fileId with version or requestId, or pass daily with requestId.',
  );
}
const append = incrementalTool(
  'append_to_note',
  'Append whole lines to a note or section. Pass daily instead of fileId to append to a daily note, creating it from its template when needed. Give a new UUID as requestId, or the last version if you target a fileId. Reuse that identity only to retry this call. Concurrent text merges. Each accepted call creates one History version. Use returnText: {} for the first page of saved text, or set returnText.heading to read one saved section.',
  { text: textSchema, heading: anchorSchema },
  ['text'],
  appendRanges,
);
const patch = incrementalTool(
  'patch_note',
  'Apply up to 100 changes in one History version. Put each operation in the changes array, for example changes: [{operation: "replace_table_row", firstCell: "T-54", text: "| T-54 | Done |"}]. Each exact anchor, heading or row must match once. Ranges and insert points must be separate. Give the last version you read or a new UUID as requestId. Use the same identity to retry. Set returnText to {} to read the first page of saved text, or give returnText.heading for one saved section. Concurrent text merges.',
  {
    changes: {
      type: 'array',
      minItems: 1,
      maxItems: maxPatchChanges,
      items: {
        oneOf: [
          ...['insert_before', 'insert_after', 'replace'].map((operation) =>
            objectSchema(
              {
                operation: { const: operation },
                anchor: anchorSchema,
                text: textSchema,
              },
              ['operation', 'anchor', 'text'],
            ),
          ),
          ...['insert_at_start', 'insert_at_end'].map((operation) =>
            objectSchema(
              { operation: { const: operation }, text: textSchema },
              ['operation', 'text'],
            ),
          ),
          objectSchema(
            {
              operation: { const: 'replace_section' },
              heading: headingSchema,
              text: {
                ...textSchema,
                description:
                  'New section body. The heading stays in place. This replaces any child headings and their text.',
              },
            },
            ['operation', 'heading', 'text'],
          ),
          objectSchema(
            {
              operation: { const: 'replace_table_row' },
              firstCell: {
                ...anchorSchema,
                description:
                  'Exact Markdown in the first cell of one data row. Omit its surrounding spaces and pipe separators.',
              },
              heading: {
                ...headingSchema,
                description:
                  'Optional exact heading to limit the search to one section.',
              },
              text: {
                ...anchorSchema,
                description: 'The complete new row as one line of Markdown.',
              },
            },
            ['operation', 'firstCell', 'text'],
          ),
        ],
      },
    },
  },
  ['changes'],
  patchRanges,
);
export const incrementalTools = [append, patch];
