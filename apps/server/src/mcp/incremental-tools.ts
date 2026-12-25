/** Receipt-safe incremental edits through the existing sync contract. */
import { randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { requestDigest, type DocumentRangeEdit } from '@tidynotebook/core';
import { createDocumentService } from '@tidynotebook/storage-server';
import type { Tool } from '@modelcontextprotocol/server';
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
  headingOccurrenceSchema,
  headingSelection,
  noteSection,
  NoteStateFailure,
  noteSelections,
} from './note-sections.ts';
import { noteTextPageSchema, readNotePage } from './read-tools.ts';
import { dailyNoteOperations, dailyTargetSchema } from './daily-note.ts';
import { toolMutationId } from './mutation-id.ts';
import {
  accepted,
  exactMatch,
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
  try {
    return exactMatch(source, anchor, 'anchor');
  } catch (error) {
    if (error instanceof ToolFailure) throw new NoteStateFailure(error.message);
    throw error;
  }
}
function appendRanges(
  input: Record<string, unknown>,
  source: string,
): DocumentRangeEdit[] {
  const { heading, occurrence } = headingSelection(input);
  const offset =
    heading !== undefined
      ? noteSection(source, heading, occurrence, true).end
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
      const { occurrence } = headingSelection(change);
      const { headingEnd, end } = selection.section(
        text(change, 'heading'),
        occurrence,
      );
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
      const { heading, occurrence } = headingSelection(change);
      const { start, end } = selection.tableRow(
        text(change, 'firstCell'),
        heading,
        occurrence,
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
/** What makes a second call a retry of the first one. */
function callIdentity(edit: Record<string, unknown>): Record<string, unknown> {
  const { workspaceId, fileId, requestId, version } = edit;
  if (requestId === undefined || version !== undefined) return edit;
  return {
    workspaceId,
    ...(fileId === undefined ? { daily: true } : { fileId }),
    requestId,
  };
}

/**
 * The revision ID of a change with a request ID. It does not name the version,
 * so a retry finds the change when only one of the two calls has a version.
 */
function changeRevision(
  grantId: string,
  name: string,
  edit: Record<string, unknown>,
): string | null {
  const { version: _version, ...change } = edit;
  return change.requestId === undefined || change.fileId === undefined
    ? null
    : toolMutationId(grantId, `${name}:revision`, change);
}

/**
 * Whether the change of a revision ID is new, saved before, or repeated on
 * purpose by an app that knows a version from after that change.
 */
async function changeState(
  call: ContractCall,
  workspaceId: string,
  revisionId: string,
  version: unknown,
): Promise<'new' | 'saved' | 'repeated'> {
  const read = async (id: string) => {
    const answer = await call('getRevision', {
      params: { workspaceId, revisionId: id },
      query: { content: 'text' },
    });
    return answer.status === 404
      ? null
      : writeContract(async () => answer, 'getRevision', {});
  };
  const saved = await read(revisionId);
  if (saved === null) return 'new';
  if (typeof version !== 'string') return 'saved';
  if (version === revisionId) return 'repeated';
  const known = await read(version);
  return known !== null &&
    Date.parse(text(known, 'serverTime')) >
      Date.parse(text(saved, 'serverTime'))
    ? 'repeated'
    : 'saved';
}

/** Finds the save of an earlier attempt of the same change. */
async function earlierChange(
  call: ContractCall,
  grantId: string,
  name: string,
  edit: Record<string, unknown>,
  mutationId: string,
) {
  const workspaceId = text(edit, 'workspaceId');
  const probe = await incrementalProbe(name, edit);
  const changeId = changeRevision(grantId, name, edit);
  let revisionId = changeId ?? randomUUID();
  return {
    revisionId: () => revisionId,
    async isSaved() {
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
      if (receipt.status !== 'absent') return true;
      if (changeId === null) return false;
      const state = await changeState(
        call,
        workspaceId,
        changeId,
        edit.version,
      );
      if (state === 'repeated') revisionId = randomUUID();
      return state === 'saved';
    },
  };
}

type SavedNote = ReturnType<typeof accepted> & { readonly headMoved: boolean };

async function withSavedText(
  saved: SavedNote,
  returnText: unknown,
  call: ContractCall,
) {
  if (returnText === undefined) return saved;
  try {
    const savedText = await readNotePage(
      {
        ...record(returnText),
        workspaceId: saved.workspaceId,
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
  const replyOptions = {
    returnText: objectSchema({
      heading: headingSchema,
      headingOccurrence: headingOccurrenceSchema,
    }),
  };
  const append = name === 'append_to_note';
  const noteInput = objectSchema(
    { ...identity, requestId: idSchema, ...replyOptions, ...properties },
    ['workspaceId', 'fileId', ...required],
  );
  const identities = [
    { properties: { version: idSchema }, required: ['version'] },
    { properties: { requestId: idSchema }, required: ['requestId'] },
  ];
  const inputSchemaWith = (oneNote: Tool['inputSchema']) =>
    append
      ? {
          type: 'object' as const,
          oneOf: [
            oneNote,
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
      : oneNote;
  return writeTool(
    {
      name,
      description,
      inputSchema: inputSchemaWith({ ...noteInput, oneOf: identities }),
      outputSchema,
      annotations: { destructiveHint: true, openWorldHint: true },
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
      const mutationId = toolMutationId(grantId, name, callIdentity(edit));
      const change = await earlierChange(call, grantId, name, edit, mutationId);
      const earlier = {
        workspaceId,
        ...(fileId === undefined ? {} : { fileId }),
        changed: false,
        earlierAttempt: true,
        message: earlierMessage,
      };
      if (await change.isSaved()) return earlier;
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
            return withSavedText(
              { ...daily, headMoved: false },
              returnText,
              call,
            );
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
                  revisionId: change.revisionId(),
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
          return withSavedText(saved, returnText, call);
        }
        throw new Error('The bounded edit did not end.');
      } catch (error) {
        if (error instanceof NoteStateFailure && (await change.isSaved()))
          return earlier;
        throw error;
      }
    },
    'notes:write',
    name === 'patch_note'
      ? 'Give workspaceId, fileId, and version or requestId. Put each operation and its fields inside the changes array.'
      : 'Give workspaceId and text. Pass fileId with version or requestId, or pass daily with requestId.',
    inputSchemaWith({ ...noteInput, anyOf: identities }),
  );
}
const append = incrementalTool(
  'append_to_note',
  'Append whole lines of text in workspaceId. For fileId, give either version or a new requestId UUID. For daily, give requestId and omit fileId and version. Reuse a requestId only for a retry of the same append. To append to one section, give heading as its complete Markdown line, such as ## Plan. Use headingOccurrence for repeated headings, counting from 1. Use returnText: {} for the first saved page or give a heading for a saved section. Published links can expose the new text. Reports a missing or ambiguous heading when the target is unclear.',
  {
    text: textSchema,
    heading: anchorSchema,
    headingOccurrence: headingOccurrenceSchema,
  },
  ['text'],
  appendRanges,
);
const patch = incrementalTool(
  'patch_note',
  'Apply up to 100 changes to a note in one History version. Give workspaceId, fileId and the changes array. Example: {"changes":[{"operation":"replace_table_row","firstCell":"T-54","text":"| T-54 | Done |"}]}. Match exact anchors and table cells. An insert or a replacement at an anchor adds no line break. To add a line or a table row after an anchor, start text with a line break. Give heading as its complete Markdown line, such as ## Plan. Use headingOccurrence for a repeated heading, counting from 1. Give either the last version or a new requestId UUID, not both. Reuse a requestId only for a retry. Use returnText for saved text. Published links can expose the changed text. Reports missing or ambiguous anchors without saving any changes.',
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
              headingOccurrence: headingOccurrenceSchema,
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
              headingOccurrence: headingOccurrenceSchema,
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
