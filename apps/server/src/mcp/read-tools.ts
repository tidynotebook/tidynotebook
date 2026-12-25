/** The six read mappings of plan 022. Only the contract port reaches data. */
import {
  cleanFolderPath,
  normalizePath,
  workspaceRoles,
} from '@tidynotebook/core';
import { classifyUrl } from '@tidynotebook/markdown';
import {
  decodeWorkspaceCursor,
  encodeWorkspaceCursor,
  maxWorkspaceCursorLength,
} from '../workspace-cursor.ts';
import type { ContractCall, McpTool } from './registry.ts';
import {
  searchCursor,
  searchPosition,
  workspaceBoundary,
  workspacePage,
} from './search-position.ts';
import {
  headingOccurrenceSchema,
  headingSchema,
  headingSelection,
  noteSection,
} from './note-sections.ts';
import {
  decodeNoteCursor,
  encodeNoteCursor,
  noteCursorSchema,
  splitPair,
} from './note-page-cursor.ts';
import {
  arraySchema,
  cursorSchema,
  fits,
  idSchema,
  limitSchema,
  nextCursorSchema,
  nextOffsetSchema,
  noteIdentity,
  notePageUnits,
  noteProperties,
  noteRequired,
  nullableText,
  number,
  objectSchema,
  offsetPage,
  offsetSchema,
  pageLimit,
  readContract,
  readContractAnswer,
  readTool,
  record,
  rows,
  searchMatchLimit,
  searchWorkspaceLimit,
  text,
  tooLarge,
  ToolFailure,
} from './read-support.ts';
import { listTags, notesToReadSchema, taggedNotes } from './tag-tools.ts';

const noteInput = { workspaceId: idSchema, fileId: idSchema };
const noteKeys = ['workspaceId', 'fileId'];
const pageInput = { offset: offsetSchema, limit: limitSchema };
const nullableVersion = { anyOf: [idSchema, { type: 'null' }] };
const summarySchema = objectSchema(
  { ...noteProperties, version: nullableVersion },
  [...noteRequired, 'version'],
);
const workspaceSchema = objectSchema(
  {
    workspaceId: idSchema,
    name: { type: 'string', minLength: 1, maxLength: 200 },
    role: { enum: [...workspaceRoles] },
    personal: { type: 'boolean' },
  },
  ['workspaceId', 'name', 'role', 'personal'],
);
const searchHitSchema = objectSchema(
  {
    ...noteProperties,
    version: idSchema,
    excerpt: {
      type: 'array',
      maxItems: 128,
      items: objectSchema(
        {
          text: { type: 'string', maxLength: 1024 },
          marked: { type: 'boolean' },
        },
        ['text', 'marked'],
      ),
    },
  },
  [...noteRequired, 'version', 'excerpt'],
);

const workspaceCursorSchema = {
  ...cursorSchema,
  maxLength: maxWorkspaceCursorLength,
};

const listWorkspaces = readTool(
  {
    name: 'list_workspaces',
    description:
      'List one page of the workspaces in this account. Use limit for the page size and pass nextCursor as cursor to continue. Refuses an invalid cursor.',
    inputSchema: objectSchema({
      cursor: workspaceCursorSchema,
      limit: limitSchema,
    }),
    outputSchema: objectSchema(
      {
        workspaces: arraySchema(workspaceSchema),
        nextCursor: workspaceCursorSchema,
      },
      ['workspaces'],
    ),
  },
  ['listWorkspaces'],
  async (input, call) => {
    const cursor = typeof input.cursor === 'string' ? input.cursor : null;
    if (cursor !== null && decodeWorkspaceCursor(cursor) === null)
      throw new ToolFailure(
        'This workspace cursor is not valid. Start the list again.',
      );
    let limit = pageLimit(input);
    for (;;) {
      const page = await workspacePage(call, limit, cursor);
      const workspaces = page.workspaces.map(
        ({ workspaceId, name, role, personal }) => ({
          workspaceId,
          name,
          role,
          personal,
        }),
      );
      const body = {
        workspaces,
        ...(page.nextCursor === null ? {} : { nextCursor: page.nextCursor }),
      };
      if (fits(body)) return body;
      if (limit === 1) tooLarge();
      limit = Math.max(1, Math.floor(limit / 2));
    }
  },
  (input) =>
    input !== null &&
    typeof input === 'object' &&
    Object.hasOwn(input, 'offset')
      ? 'Use cursor from nextCursor to continue. Start the list again without offset.'
      : undefined,
);

/** Re-read with a smaller contract limit, so its own cursor stays exact. */
async function cursorPage(
  input: Record<string, unknown>,
  call: ContractCall,
  history: boolean,
) {
  const workspaceId = text(input, 'workspaceId');
  const params = history
    ? { workspaceId, fileId: text(input, 'fileId') }
    : { workspaceId };
  const cursor = input.cursor;
  const attachments = !history && input.mode === 'attachments';
  const templates = !history && input.mode === 'templates';
  let folder =
    typeof input.folder === 'string'
      ? cleanFolderPath(input.folder)
      : undefined;
  if (templates) {
    if (folder !== undefined || input.trash === true)
      throw new ToolFailure(
        'Template mode uses the live notes in the workspace template folder. Leave out folder and trash.',
      );
    const settings = await readContract(call, 'getTemplateSettings', {
      params: { workspaceId },
    });
    folder = text(settings, 'folder');
  }
  let limit = pageLimit(input);
  for (;;) {
    const query = {
      limit,
      ...(typeof cursor === 'string' ? { cursor } : {}),
      ...(!history
        ? {
            sort: typeof input.sort === 'string' ? input.sort : 'updated',
            ...(folder === undefined ? {} : { folder }),
            ...(attachments
              ? { kind: 'attachment' }
              : templates
                ? { kind: 'note' }
                : {}),
          }
        : {}),
    };
    const operation = history
      ? 'listHistory'
      : input.trash === true
        ? 'listDeletedFiles'
        : 'listFiles';
    const answer = await readContract(call, operation, { params, query });
    const entries = rows(answer, history ? 'revisions' : 'files');
    const items = history
      ? entries
          .filter(
            (entry) =>
              entry.objectId === null && text(entry, 'path').endsWith('.md'),
          )
          .map((entry) => ({
            ...noteIdentity(workspaceId, entry),
            version: text(entry, 'revisionId'),
            deleted: entry.deleted,
            size: entry.size,
            message: entry.message,
            isCheckpoint: entry.isCheckpoint,
            merged: entry.merged,
            restoredFrom: entry.restoredFrom,
          }))
      : entries
          .filter(
            (entry) => entry.kind === (attachments ? 'attachment' : 'note'),
          )
          .map((entry) => {
            const item = noteIdentity(workspaceId, entry);
            return {
              ...item,
              ...(attachments
                ? { name: item.path.slice(item.path.lastIndexOf('/') + 1) }
                : {}),
              version: entry.headRevisionId,
            };
          });
    const body = {
      [history ? 'revisions' : attachments ? 'attachments' : 'notes']: items,
      nextCursor: nullableText(answer, 'nextCursor'),
    };
    if (fits(body)) return body;
    if (limit === 1) tooLarge();
    limit = Math.max(1, Math.floor(limit / 2));
  }
}
const listNotes = readTool(
  {
    name: 'list_notes',
    description:
      'List notes in workspaceId by path or latest change. Use mode templates for the template folder or mode attachments for private attachment metadata. Give folder to filter by path, or an empty string for root. Give tag for the notes with a tag or a tag below it: then only notesToRead 0 means a complete answer. Set trash to true for deleted files. Pass nextCursor with the same options to continue. Refuses an invalid cursor or folder and Trash filters in template mode.',
    inputSchema: objectSchema(
      {
        workspaceId: idSchema,
        limit: limitSchema,
        cursor: cursorSchema,
        sort: { enum: ['path', 'updated'] },
        trash: { type: 'boolean' },
        folder: { type: 'string', maxLength: 1024 },
        tag: { type: 'string', minLength: 1, maxLength: 256 },
        mode: { enum: ['templates', 'attachments'] },
      },
      ['workspaceId'],
    ),
    outputSchema: objectSchema(
      {
        notes: arraySchema(summarySchema),
        attachments: arraySchema(summarySchema),
        nextCursor: nextCursorSchema,
        notesToRead: notesToReadSchema,
      },
      ['nextCursor'],
    ),
  },
  ['listFiles', 'listDeletedFiles', 'getTemplateSettings', 'listTaggedNotes'],
  (input, call) =>
    typeof input.tag === 'string'
      ? taggedNotes(input, input.tag, call)
      : cursorPage(input, call, false),
);

async function readNoteId(
  input: Record<string, unknown>,
  workspaceId: string,
  call: ContractCall,
) {
  if (typeof input.fileId === 'string') return input.fileId;
  const raw = text(input, 'path');
  const source = typeof input.fromPath === 'string' ? input.fromPath : '';
  let candidate = raw;
  if (source !== '' || raw.startsWith('/notes/')) {
    const link = classifyUrl(raw, source);
    if (link.kind === 'note') return link.id;
    if (link.kind === 'relative') candidate = link.path;
    else if (link.kind === 'fragment') candidate = source;
    else throw new ToolFailure('Give a private note link in this workspace.');
  }
  const path = normalizePath(
    /\.md$/i.test(candidate) ? candidate : `${candidate}.md`,
  );
  if (!path.ok)
    throw new ToolFailure(
      'Give a stored note path, such as Folder/Name.md, without a leading slash.',
    );
  const page = await readContract(call, 'listFiles', {
    params: { workspaceId },
    query: { path: path.value, limit: 1 },
  });
  const note = rows(page, 'files')[0];
  if (!note || note.kind !== 'note')
    throw new ToolFailure(
      'No live note uses this path. Use search_notes or list_notes to select a note.',
    );
  return text(note, 'fileId');
}
export type StoredNote = {
  readonly identity: ReturnType<typeof noteIdentity>;
  readonly version: string;
  readonly source: string;
};

/** Reads the current text of a note, or the text of one saved version. */
export async function storedNote(
  input: Record<string, unknown>,
  workspaceId: string,
  call: ContractCall,
): Promise<StoredNote> {
  const fileId = await readNoteId(input, workspaceId, call);
  let revision: Record<string, unknown>;
  let metadata: Record<string, unknown>;
  if (typeof input.version === 'string') {
    revision = await readContract(call, 'getRevision', {
      params: { workspaceId, revisionId: input.version },
      query: { content: 'text' },
    });
    metadata = revision;
  } else {
    const file = await readContract(call, 'getFile', {
      params: { workspaceId, fileId },
      query: { content: 'text' },
    });
    if (file.head === null)
      throw new ToolFailure(
        'This note has no saved text. Save it in the application and try again.',
      );
    revision = record(file.head);
    metadata = file;
  }
  if (
    revision.fileId !== fileId ||
    revision.kind !== 'note' ||
    revision.deleted === true ||
    typeof revision.text !== 'string'
  )
    throw new ToolFailure(
      'This version has no text for this note. Read the note list and try again.',
    );
  return {
    identity: noteIdentity(workspaceId, metadata),
    version: text(revision, 'revisionId'),
    source: revision.text,
  };
}

/** One page of the selected text, as long as `fitsPage` permits. */
export function notePage(
  { identity, version, source: note }: StoredNote,
  selection: { readonly start: number; readonly end: number },
  offset: number,
  fitsPage: (body: Record<string, unknown>) => boolean,
) {
  const { start, end: selectionEnd } = selection;
  if (
    selectionEnd > note.length ||
    splitPair(note, start) ||
    splitPair(note, selectionEnd)
  )
    throw new ToolFailure(
      'This note cursor is invalid. Read the first page again.',
    );
  const source = note.slice(start, selectionEnd);
  if (offset > source.length || splitPair(source, offset))
    throw new ToolFailure(
      'This text position is not valid. Use the next position from the last page.',
    );
  let length = Math.min(notePageUnits, source.length - offset);
  for (;;) {
    let end = offset + length;
    if (splitPair(source, end)) end += length === 1 ? 1 : -1;
    const nextOffset = end < source.length ? end : null;
    const body = {
      ...identity,
      version,
      text: source.slice(offset, end),
      offset,
      nextOffset,
      ...(nextOffset === null
        ? {}
        : {
            nextCursor: encodeNoteCursor({
              workspaceId: identity.workspaceId,
              fileId: identity.fileId,
              version,
              start,
              end: selectionEnd,
              offset: nextOffset,
            }),
          }),
    };
    if (fitsPage(body)) return body;
    if (length <= 1) tooLarge();
    length = Math.max(1, Math.floor(length / 2));
  }
}

export async function readNotePage(
  input: Record<string, unknown>,
  call: ContractCall,
  fitsPage = fits,
) {
  const continuation =
    typeof input.cursor === 'string' ? decodeNoteCursor(input.cursor) : null;
  const offset = continuation?.offset ?? number(input, 'offset', 0);
  if (offset > 0 && continuation === null && input.version === undefined)
    throw new ToolFailure(
      'A text continuation needs its version. Pass the version of the first page.',
    );
  const note = await storedNote(
    continuation === null
      ? input
      : { fileId: continuation.fileId, version: continuation.version },
    continuation?.workspaceId ?? text(input, 'workspaceId'),
    call,
  );
  const { heading, occurrence } = headingSelection(input);
  const selection =
    continuation ??
    (heading === undefined
      ? { start: 0, end: note.source.length }
      : noteSection(note.source, heading, occurrence));
  return notePage(note, selection, offset, fitsPage);
}

export const noteTextPageSchema = objectSchema(
  {
    ...noteProperties,
    version: idSchema,
    text: { type: 'string', maxLength: notePageUnits },
    offset: offsetSchema,
    nextOffset: nextOffsetSchema,
    nextCursor: noteCursorSchema,
  },
  [...noteRequired, 'version', 'text', 'offset', 'nextOffset'],
);

const noteReadFields = {
  version: idSchema,
  offset: offsetSchema,
  heading: headingSchema,
  headingOccurrence: headingOccurrenceSchema,
};
const readNote = readTool(
  {
    name: 'read_note',
    description:
      'Read a note in workspaceId by fileId or its stored path. To follow a relative Markdown link, give its destination as path and the source note path as fromPath. Give version for earlier text. To read one section, give heading as its complete Markdown line, such as ## Plan. Use headingOccurrence for a repeated heading. For more than one note or section, or for the headings of a long note, use the tool that reads many. To continue, give nextCursor as cursor and no other field. Reports a missing note, version or heading.',
    inputSchema: {
      type: 'object',
      oneOf: [
        objectSchema({ ...noteInput, ...noteReadFields }, noteKeys),
        objectSchema(
          {
            workspaceId: idSchema,
            path: noteProperties.path,
            fromPath: noteProperties.path,
            ...noteReadFields,
          },
          ['workspaceId', 'path'],
        ),
        objectSchema({ cursor: noteCursorSchema }, ['cursor']),
      ],
    },
    outputSchema: noteTextPageSchema,
  },
  ['getFile', 'getRevision', 'listFiles'],
  (input, call) => readNotePage(input, call),
  'Give workspaceId and either fileId or path. To continue a note, give cursor and no other field.',
);

const listBacklinks = readTool(
  {
    name: 'list_backlinks',
    description:
      'List notes that link to the note named by workspaceId and fileId. Send cursor: null for the first cursor page, then pass nextCursor as cursor until it is null. An offset page sees up to 100 backlinks. Pass nextOffset as offset to continue an offset page. Refuses a request that gives both cursor and offset.',
    inputSchema: objectSchema(
      {
        ...noteInput,
        ...pageInput,
        cursor: { anyOf: [...nextCursorSchema.anyOf] },
      },
      noteKeys,
    ),
    outputSchema: objectSchema(
      {
        backlinks: arraySchema(
          objectSchema({ ...noteProperties, version: idSchema }, [
            ...noteRequired,
            'version',
          ]),
        ),
        nextOffset: nextOffsetSchema,
        nextCursor: nextCursorSchema,
      },
      ['backlinks', 'nextOffset'],
    ),
  },
  ['listBacklinks'],
  async (input, call) => {
    const workspaceId = text(input, 'workspaceId');
    const params = { workspaceId, fileId: text(input, 'fileId') };
    const limit = pageLimit(input);
    function summaries(answer: Record<string, unknown>) {
      return rows(answer, 'backlinks').map((entry) => ({
        ...noteIdentity(workspaceId, entry),
        version: text(entry, 'revisionId'),
      }));
    }
    if (input.cursor === undefined) {
      const answer = await readContract(call, 'listBacklinks', { params });
      return offsetPage(
        summaries(answer),
        number(input, 'offset', 0),
        limit,
        'backlinks',
      );
    }
    if (input.offset !== undefined)
      throw new ToolFailure(
        'Use cursor or offset. For a cursor page, omit offset.',
      );
    let size = limit;
    for (;;) {
      const query = {
        limit: size,
        ...(typeof input.cursor === 'string' ? { cursor: input.cursor } : {}),
      };
      const answer = await call('listBacklinks', { params, query });
      if (answer.status === 400)
        throw new ToolFailure(
          'This backlink cursor is not valid. Start again with cursor set to null.',
        );
      const page = readContractAnswer(answer);
      const body = {
        backlinks: summaries(page),
        nextOffset: null,
        nextCursor: nullableText(page, 'nextCursor'),
      };
      if (fits(body)) return body;
      if (size === 1) tooLarge();
      size = Math.max(1, Math.floor(size / 2));
    }
  },
);
const listNoteHistory = readTool(
  {
    name: 'list_note_history',
    description:
      'List saved versions for workspaceId and fileId. Each entry includes its version ID without the note text. Pass nextCursor as cursor to continue. Reports an unavailable note or invalid cursor.',
    inputSchema: objectSchema(
      { ...noteInput, limit: limitSchema, cursor: idSchema },
      noteKeys,
    ),
    outputSchema: objectSchema(
      {
        revisions: arraySchema(
          objectSchema(
            {
              ...noteProperties,
              version: idSchema,
              deleted: { type: 'boolean' },
              size: { type: 'integer', minimum: 0 },
              message: {
                anyOf: [{ type: 'string', maxLength: 512 }, { type: 'null' }],
              },
              isCheckpoint: { type: 'boolean' },
              merged: { type: 'boolean' },
              restoredFrom: nullableVersion,
            },
            [
              ...noteRequired,
              'version',
              'deleted',
              'size',
              'message',
              'isCheckpoint',
              'merged',
              'restoredFrom',
            ],
          ),
        ),
        nextCursor: { anyOf: [idSchema, { type: 'null' }] },
      },
      ['revisions', 'nextCursor'],
    ),
  },
  ['listHistory'],
  (input, call) => cursorPage(input, call, true),
);

async function searchHits(
  call: ContractCall,
  workspaceId: string,
  query: string,
  skipUnavailable = false,
) {
  const answer = await call('searchFiles', {
    params: { workspaceId },
    query: { query, limit: searchMatchLimit },
  });
  if (skipUnavailable && [403, 404, 410].includes(answer.status)) return [];
  return rows(readContractAnswer(answer), 'hits').map((entry) => ({
    ...noteIdentity(workspaceId, entry),
    version: text(entry, 'revisionId'),
    excerpt: rows(entry, 'excerpt').map(({ text, marked }) => ({
      text,
      marked,
    })),
  }));
}
const searchNotes = readTool(
  {
    name: 'search_notes',
    description: `Find notes by name or body text for a query. Give workspaceId to search one workspace, or omit it to search the account. Each workspace returns at most ${searchMatchLimit} matches. Use a narrower query to find more. For one workspace pass nextOffset as offset. For the account pass nextCursor as cursor with the same query. An account page can be empty and still have a nextCursor. Refuses a continuation for the wrong search mode.`,
    inputSchema: objectSchema(
      {
        workspaceId: idSchema,
        query: { type: 'string', minLength: 1, maxLength: 256 },
        ...pageInput,
        cursor: cursorSchema,
      },
      ['query'],
    ),
    outputSchema: objectSchema(
      {
        hits: arraySchema(searchHitSchema),
        nextOffset: nextOffsetSchema,
        nextCursor: nextCursorSchema,
      },
      ['hits', 'nextOffset', 'nextCursor'],
    ),
  },
  ['listWorkspaces', 'searchFiles'],
  async (input, call) => {
    const query = text(input, 'query');
    const limit = pageLimit(input);
    if (typeof input.workspaceId === 'string') {
      if (input.cursor !== undefined)
        throw new ToolFailure(
          'This search needs a numeric position. Use the next position from the last page.',
        );
      // Include every output field in the size check.
      const page = offsetPage(
        await searchHits(call, input.workspaceId, query),
        number(input, 'offset', 0),
        limit,
        'hits',
        { nextCursor: null },
      );
      return { ...page, nextCursor: null };
    }
    if (input.offset !== undefined)
      throw new ToolFailure(
        'This search needs its cursor. Use the cursor from the last page.',
      );
    const position = await searchPosition(input, query, call);
    const page = await workspacePage(
      call,
      searchWorkspaceLimit - (position.activeWorkspace === null ? 0 : 1),
      position.after,
    );
    const visits = page.workspaces
      .map((workspace) => {
        const boundary = workspaceBoundary(workspace);
        return {
          workspaceId: boundary.workspaceId,
          after: encodeWorkspaceCursor(boundary),
          hitOffset: 0,
        };
      })
      .filter(({ workspaceId }) => workspaceId !== position.activeWorkspace);
    if (position.activeWorkspace !== null && position.after !== null)
      visits.unshift({
        workspaceId: position.activeWorkspace,
        after: position.after,
        hitOffset: position.hitOffset,
      });
    const hits: Record<string, unknown>[] = [];
    let lastCursor: string | null = null;
    for (const [index, visit] of visits.entries()) {
      const matches = await searchHits(call, visit.workspaceId, query, true);
      for (let offset = visit.hitOffset; offset < matches.length; offset += 1) {
        const item = matches[offset];
        if (item === undefined) throw new Error('The search match is missing.');
        const moreInWorkspace = offset + 1 < matches.length;
        const moreWorkspaces =
          index + 1 < visits.length || page.nextCursor !== null;
        const nextCursor = moreInWorkspace
          ? searchCursor(query, visit.after, visit.workspaceId, offset + 1)
          : moreWorkspaces
            ? searchCursor(query, visit.after)
            : null;
        if (!fits({ hits: [...hits, item], nextOffset: null, nextCursor })) {
          if (hits.length === 0) tooLarge();
          return { hits, nextOffset: null, nextCursor: lastCursor };
        }
        hits.push(item);
        lastCursor = nextCursor;
        if (hits.length === limit)
          return { hits, nextOffset: null, nextCursor };
      }
    }
    const body = {
      hits,
      nextOffset: null,
      nextCursor:
        page.nextCursor === null ? null : searchCursor(query, page.nextCursor),
    };
    return fits(body) ? body : { ...body, nextCursor: lastCursor };
  },
);

export const readTools: readonly McpTool[] = [
  listWorkspaces,
  listNotes,
  readNote,
  searchNotes,
  listTags,
  listBacklinks,
  listNoteHistory,
];
