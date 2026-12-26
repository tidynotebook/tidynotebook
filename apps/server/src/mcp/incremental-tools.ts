/** Receipt-safe incremental edits through the existing sync contract. */
import { randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { requestDigest, type DocumentRangeEdit } from '@tidynotebook/core';
import { createDocumentService } from '@tidynotebook/storage-server';
import { frontMatterLines } from '@tidynotebook/markdown';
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
  assertTableRow,
  headingSchema,
  headingOccurrenceSchema,
  headingSelection,
  noteSection,
  NoteStateFailure,
  noteSelections,
} from './note-sections.ts';
import { noteTextPageSchema, readNotePage } from './read-tools.ts';
import {
  dailyNoteTarget,
  dailyNoteText,
  dailyTargetSchema,
  findDailyNote,
} from './daily-note.ts';
import { reusedRequestMessage, toolMutationId } from './mutation-id.ts';
import {
  accepted,
  documentText,
  exactMatch,
  maxWriteTextUnits,
  unsavedText,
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
/** Reserved operation names cannot equal a commitChangeset request digest. */
export function incrementalProbe(
  name: string,
  input: Record<string, unknown>,
): Promise<string> {
  return requestDigest(`mcp:${name}:receipt-probe`, {}, input);
}
async function contractBody(
  id: 'getFile' | 'commitChangeset' | 'appendToNote' | 'appendToDailyNote',
  answer: ContractAnswer,
) {
  if (
    [404, 410, 413].includes(answer.status) ||
    (id !== 'getFile' && answer.status === 422)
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
  const source = documentText(bytes);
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
/** Text for the start of a note goes below its properties, which stay first. */
function startInsert(source: string, value: string): DocumentRangeEdit {
  const properties = frontMatterLines(source);
  if (properties === null) return { offset: 0, length: 0, text: value };
  if (frontMatterLines(value) !== null)
    throw new NoteStateFailure(
      'The note has properties already, so the new text cannot start with properties. To change the properties, replace their exact text. To add other text, leave out the properties.',
    );
  const lineBreak = /\r?\n/g;
  lineBreak.lastIndex = properties.close;
  return lineBreak.test(source)
    ? { offset: lineBreak.lastIndex, length: 0, text: value }
    : { offset: source.length, length: 0, text: `\n${value}` };
}

/** The new body of a section. An app can also give the heading that stays. */
function sectionBody(heading: string, value: string): string {
  const text = value.replace(/^(?:[ \t]*\r?\n)+/, '');
  const rest = text.startsWith(heading) ? text.slice(heading.length) : null;
  const end = rest === null ? null : /^[ \t]*(?:\r?\n|$)/.exec(rest);
  return rest === null || end === null ? value : rest.slice(end[0].length);
}

function patchRanges(
  input: Record<string, unknown>,
  source: string,
): DocumentRangeEdit[] {
  const selection = noteSelections(source);
  return rows(input, 'changes').map((change) => {
    const operation = text(change, 'operation');
    const value = text(change, 'text');
    if (operation === 'insert_at_start') return startInsert(source, value);
    if (operation === 'insert_at_end')
      return { offset: source.length, length: 0, text: value };
    if (operation === 'replace_section') {
      const { occurrence } = headingSelection(change);
      const { start, headingEnd, end } = selection.section(
        text(change, 'heading'),
        occurrence,
      );
      const newline =
        /^\r\n|^[\r\n]/.exec(source.slice(headingEnd))?.[0] ?? '\n';
      const given = sectionBody(source.slice(start, headingEnd), value);
      let body = newline + given;
      if (end < source.length && given !== '') {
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
      const row = selection.tableRow(
        text(change, 'firstCell'),
        heading,
        occurrence,
      );
      assertTableRow(row, value);
      const { start, end } = row;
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

/** The ranges of a change, and the text that each of them replaces. */
type PatchTargets = {
  readonly ranges: readonly DocumentRangeEdit[];
  readonly replaced: readonly string[];
};

function patchTargets(
  input: Record<string, unknown>,
  source: string,
): PatchTargets {
  const ranges = patchRanges(input, source);
  return {
    ranges,
    replaced: ranges.map(({ offset, length }) =>
      source.slice(offset, offset + length),
    ),
  };
}

/**
 * What makes a second call a retry of the first one. Without a version, the
 * request ID alone names the call, so its content needs a comparison.
 */
function callIdentity(
  grantId: string,
  name: string,
  edit: Record<string, unknown>,
) {
  const { workspaceId, fileId, requestId, version } = edit;
  if (requestId === undefined || version !== undefined)
    return {
      mutationId: toolMutationId(grantId, name, edit),
      uncomparedId: null,
    };
  const identity = {
    workspaceId,
    ...(fileId === undefined ? { daily: true } : { fileId }),
    requestId,
  };
  return {
    mutationId: toolMutationId(grantId, `${name}:request`, identity),
    /**
     * Earlier servers saved under this ID. Their daily notes have no revision
     * ID to compare, so such a receipt always counts as a retry.
     */
    uncomparedId: toolMutationId(grantId, name, identity),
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
  return change.requestId === undefined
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

/**
 * Finds the save of an earlier attempt of the same change. Refuses a request
 * ID that already saved another change.
 */
async function earlierChange(
  call: ContractCall,
  grantId: string,
  name: string,
  edit: Record<string, unknown>,
) {
  const workspaceId = text(edit, 'workspaceId');
  const probe = await incrementalProbe(name, edit);
  const { mutationId, uncomparedId } = callIdentity(grantId, name, edit);
  const changeId = changeRevision(grantId, name, edit);
  let revisionId = changeId ?? randomUUID();
  async function hasReceipt(id: string) {
    const receipt = await writeContract(call, 'getMutationReceipt', {
      params: { workspaceId, mutationId: id },
      query: { digest: probe },
    });
    if (
      !['absent', 'other_request', 'accepted'].includes(text(receipt, 'status'))
    )
      throw new Error('The receipt state is missing.');
    return receipt.status !== 'absent';
  }
  return {
    mutationId,
    revisionId: () => revisionId,
    async isSaved() {
      if (await hasReceipt(mutationId)) {
        if (
          uncomparedId !== null &&
          changeId !== null &&
          (await changeState(call, workspaceId, changeId, undefined)) === 'new'
        )
          throw new ToolFailure(reusedRequestMessage);
        return true;
      }
      if (uncomparedId !== null && (await hasReceipt(uncomparedId)))
        return true;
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

/** What one attempt sends, so that the server and a retry know it again. */
type Attempt = {
  readonly mutationId: string;
  readonly revisionId: () => string;
};

/** Saves the change, or gives `null` when an earlier attempt saved it. */
type Save = (
  input: Record<string, unknown>,
  call: ContractCall,
  attempt: Attempt,
) => Promise<SavedNote | null>;

/** The text that an append to a daily note starts from. */
async function dailySource(
  workspaceId: string,
  selector: unknown,
  call: ContractCall,
): Promise<string> {
  const target = await dailyNoteTarget(call, workspaceId, selector);
  const note = await findDailyNote(call, workspaceId, target.path);
  return note === null
    ? dailyNoteText(call, workspaceId, target)
    : (await readHead({ workspaceId, fileId: note.fileId }, call)).source;
}

const saveAppend: Save = async (input, call, { mutationId, revisionId }) => {
  const workspaceId = text(input, 'workspaceId');
  const { daily } = input;
  const { heading, occurrence } = headingSelection(input);
  if (input.text === '')
    throw new NoteStateFailure('Give the text to add. It is empty.');
  const id = daily === undefined ? 'appendToNote' : 'appendToDailyNote';
  const answer = await call(id, {
    params: {
      workspaceId,
      ...(daily === undefined ? { fileId: text(input, 'fileId') } : {}),
    },
    body: {
      ...(daily === undefined ? {} : record(daily)),
      text: input.text,
      ...(heading === undefined ? {} : { heading }),
      ...(occurrence === undefined ? {} : { headingOccurrence: occurrence }),
      mutationId,
      revisionId: revisionId(),
      deviceId: 'mcp',
    },
  });
  const code = answer.status < 400 ? undefined : record(answer.body).code;
  if (code === 'mutation_reused') return null;
  // The answer of a write holds no text of the note, so the words that help
  // with a heading, a date or a time zone come from a read.
  if (code === 'heading_not_found' && heading !== undefined) {
    const source =
      daily === undefined
        ? (await readHead(input, call)).source
        : await dailySource(workspaceId, daily, call);
    noteSection(source, heading, occurrence, true);
    throw new NoteStateFailure(
      'The headings of the note changed. Read the note and try again.',
    );
  }
  if (answer.status === 400 && daily !== undefined)
    await dailyNoteTarget(call, workspaceId, daily);
  const saved = await contractBody(id, answer);
  const { parents } = record(saved.revision);
  return {
    ...accepted(workspaceId, saved),
    headMoved:
      typeof input.version === 'string' &&
      Array.isArray(parents) &&
      !parents.includes(input.version),
  };
};

/**
 * Refuses a change whose target another save changed after the first read, so
 * no text is replaced that the app did not know.
 */
function assertSameTargets(
  input: Record<string, unknown>,
  before: PatchTargets,
  { ranges, replaced }: PatchTargets,
): void {
  const changed = replaced.findIndex(
    (target, index) =>
      target !== before.replaced[index] && target !== ranges[index]?.text,
  );
  if (changed === -1) return;
  const change = record(rows(input, 'changes')[changed]);
  const target =
    change.operation === 'replace_section'
      ? `the section ${text(change, 'heading')}`
      : `the table row ${text(change, 'firstCell')}`;
  throw new NoteStateFailure(
    `Another save changed ${target} at the same time. Nothing was changed. Read the note again before you change it.`,
  );
}

/**
 * Two saves of the same row or section at the same time merge to a text that
 * holds both. A change that replaces text is thus saved only on the version
 * that it read. After these tries the save merges, so that a note with many
 * changes at the same time refuses no change of another part. In a large note
 * each try is slow, so no new try starts after this time.
 */
const strictTries = 3;
const strictTimeMs = 2000;

type NoteHead = Awaited<ReturnType<typeof readHead>>;

/** Reads the note for a new try, or gives `null` if the storage is busy. */
async function readAgain(
  input: Record<string, unknown>,
  call: ContractCall,
): Promise<NoteHead | null> {
  try {
    return await readHead(input, call);
  } catch (error) {
    if (error instanceof ToolFailure && !(error instanceof NoteStateFailure))
      return null;
    throw error;
  }
}

/** The request that saves the ranges on the version that they come from. */
function patchRequest(
  input: Record<string, unknown>,
  { file, head, epoch, bytes }: NoteHead,
  ranges: readonly DocumentRangeEdit[],
  { mutationId, revisionId }: Attempt,
) {
  const fileId = text(input, 'fileId');
  const written = documents.editRanges(bytes, ranges);
  if (!written.ok) {
    if (written.error.code === 'invalid_content')
      throw new NoteStateFailure(
        'The changes overlap or split a character, or their text is not valid. Read the note again and use separate ranges and complete characters.',
      );
    throw new NoteStateFailure(unsavedText(written.error.code));
  }
  const version = text(head, 'revisionId');
  return {
    mutationId,
    deviceId: 'mcp',
    expectedHeads: { [fileId]: version },
    revisions: [
      {
        revisionId: revisionId(),
        fileId,
        parents: [version],
        path: text(file, 'path'),
        deleted: false,
        clientTime: new Date().toISOString(),
        content: {
          kind: 'markdown',
          document: {
            update: Buffer.from(
              documents.delta(
                written.value.bytes,
                documents.stateVector(bytes),
              ),
            ).toString('base64'),
            epoch,
            observed: Buffer.from(documents.observe(bytes)).toString('base64'),
          },
        },
      },
    ],
  };
}

const savePatch: Save = async (input, call, attempt) => {
  const workspaceId = text(input, 'workspaceId');
  const fileId = text(input, 'fileId');
  const replaces = rows(input, 'changes').some(({ operation }) =>
    ['replace', 'replace_section', 'replace_table_row'].includes(
      String(operation),
    ),
  );
  const startedAt = performance.now();
  let head = await readHead(input, call);
  const first = patchTargets(input, head.source);
  let targets = first;
  let staleTries = 0;
  let epochTries = 0;
  for (;;) {
    const strict =
      replaces &&
      (staleTries === 0 ||
        (staleTries < strictTries &&
          performance.now() - startedAt < strictTimeMs));
    const request = patchRequest(input, head, targets.ranges, attempt);
    const send = (body: object) =>
      call('commitChangeset', { params: { workspaceId }, body });
    let answer = await send(
      strict ? { ...request, strictHeads: true } : request,
    );
    if (strict && answer.status === 412) {
      staleTries += 1;
      const next = await readAgain(input, call);
      if (next !== null) {
        head = next;
        targets = patchTargets(input, head.source);
        assertSameTargets(input, first, targets);
        continue;
      }
      answer = await send(request);
    }
    if (answer.status === 409) {
      const code = record(answer.body).code;
      if (code === 'mutation_reused') return null;
      if (code === 'epoch_mismatch' && epochTries === 0) {
        epochTries += 1;
        head = await readHead(input, call);
        targets = patchTargets(input, head.source);
        assertSameTargets(input, first, targets);
        continue;
      }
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
    return {
      ...accepted(workspaceId, { revision }),
      headMoved:
        staleTries > 0 ||
        (typeof input.version === 'string' &&
          text(head.head, 'revisionId') !== input.version) ||
        (Array.isArray(body.superseded) && body.superseded.length > 0),
    };
  }
};

function incrementalTool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  save: Save,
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
    append
      ? [
          'getMutationReceipt',
          'getRevision',
          'appendToNote',
          'appendToDailyNote',
          'getFile',
          'getDailyNoteSettings',
          'getAccount',
          'listFiles',
        ]
      : ['getMutationReceipt', 'getFile', 'commitChangeset', 'getRevision'],
    async (input, call, grantId) => {
      if (grantId === undefined)
        throw new Error('The grant identity is missing.');
      const { returnText, ...edit } = input;
      const change = await earlierChange(call, grantId, name, edit);
      const earlier = {
        workspaceId: text(input, 'workspaceId'),
        ...(typeof input.fileId === 'string' ? { fileId: input.fileId } : {}),
        changed: false,
        earlierAttempt: true,
        message: earlierMessage,
      };
      if (await change.isSaved()) return earlier;
      try {
        const saved = await save(input, call, change);
        if (saved !== null) return await withSavedText(saved, returnText, call);
        await change.isSaved();
        return earlier;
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
  saveAppend,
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
  savePatch,
);
export const incrementalTools = [append, patch];
