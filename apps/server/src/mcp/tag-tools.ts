/** The tags of the live notes, and the notes of one tag. */
import type { ContractCall } from './registry.ts';
import {
  cursorSchema,
  fits,
  idSchema,
  limitSchema,
  nextCursorSchema,
  noteIdentity,
  nullableText,
  number,
  objectSchema,
  pageLimit,
  readContract,
  readTool,
  rows,
  text,
  tooLarge,
  ToolFailure,
} from './read-support.ts';

const defaultTags = 200;
const maxTags = 500;

export const notesToReadSchema = { type: 'integer', minimum: 0 } as const;

type TagPage = {
  readonly operation: 'listTags' | 'listTaggedNotes';
  readonly key: 'tags' | 'notes';
  readonly limit: number;
  readonly query?: Readonly<Record<string, string>>;
  readonly item: (entry: Record<string, unknown>) => Record<string, unknown>;
};

/** Reads again with a smaller limit, so the cursor of the answer stays exact. */
async function tagPage(
  input: Record<string, unknown>,
  call: ContractCall,
  { operation, key, limit: first, query = {}, item }: TagPage,
): Promise<Record<string, unknown>> {
  const { cursor } = input;
  let limit = first;
  for (;;) {
    const answer = await readContract(call, operation, {
      params: { workspaceId: text(input, 'workspaceId') },
      query: {
        ...query,
        limit,
        ...(typeof cursor === 'string' ? { cursor } : {}),
      },
    });
    const body = {
      [key]: rows(answer, key).map(item),
      nextCursor: nullableText(answer, 'nextCursor'),
      notesToRead: answer.notesToRead,
    };
    if (fits(body)) return body;
    if (limit === 1) tooLarge();
    limit = Math.max(1, Math.floor(limit / 2));
  }
}

export const listTags = readTool(
  {
    name: 'list_tags',
    description:
      'List the #tags in the notes of workspaceId, each with its number of notes. A note with area/topic also counts for area. Only notesToRead 0 means a complete answer: otherwise call again later. Pass nextCursor as cursor to continue. Refuses an invalid cursor.',
    inputSchema: objectSchema(
      {
        workspaceId: idSchema,
        limit: { ...limitSchema, default: defaultTags },
        cursor: cursorSchema,
      },
      ['workspaceId'],
    ),
    outputSchema: objectSchema(
      {
        tags: {
          type: 'array',
          maxItems: maxTags,
          items: objectSchema(
            {
              name: { type: 'string', minLength: 1 },
              notes: { type: 'integer', minimum: 1 },
            },
            ['name', 'notes'],
          ),
        },
        nextCursor: nextCursorSchema,
        notesToRead: notesToReadSchema,
      },
      ['tags', 'nextCursor', 'notesToRead'],
    ),
  },
  ['listTags'],
  (input, call) =>
    tagPage(input, call, {
      operation: 'listTags',
      key: 'tags',
      limit: Math.min(number(input, 'limit', defaultTags), maxTags),
      item: ({ name, notes }) => ({ name, notes }),
    }),
);

/** The notes of `list_notes` with a tag. The answer is in the order of paths. */
export function taggedNotes(
  input: Record<string, unknown>,
  tag: string,
  call: ContractCall,
): Promise<Record<string, unknown>> {
  if (
    input.folder !== undefined ||
    input.mode !== undefined ||
    input.trash === true ||
    input.sort === 'updated'
  )
    throw new ToolFailure(
      'A list with tag has the live notes of the workspace by path. Leave out folder, mode, trash and sort, and select from the paths in the answer.',
    );
  const workspaceId = text(input, 'workspaceId');
  return tagPage(input, call, {
    operation: 'listTaggedNotes',
    key: 'notes',
    limit: pageLimit(input),
    query: { tag },
    item: (entry) => ({
      ...noteIdentity(workspaceId, entry),
      version: text(entry, 'revisionId'),
    }),
  });
}
