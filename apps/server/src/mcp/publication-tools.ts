import { passwordBounds } from '@notesapp/core';
import type { ContractAnswer } from './registry.ts';
import {
  arraySchema,
  idSchema,
  limitSchema,
  nextOffsetSchema,
  number,
  objectSchema,
  offsetPage,
  offsetSchema,
  pageLimit,
  readContract,
  readTool,
  record,
  rows,
  text,
  ToolFailure,
} from './read-support.ts';
import { writeTool } from './write-tools.ts';

const dateTime = { type: 'string', format: 'date-time', maxLength: 64 };
const publication = objectSchema(
  {
    publicationId: idSchema,
    scope: {
      oneOf: [
        objectSchema({ kind: { const: 'note' }, fileId: idSchema }, [
          'kind',
          'fileId',
        ]),
        objectSchema({ kind: { const: 'folder' }, path: { type: 'string' } }, [
          'kind',
          'path',
        ]),
      ],
    },
    createdAt: dateTime,
    expiresAt: { anyOf: [dateTime, { type: 'null' }] },
    passwordProtected: { type: 'boolean' },
    takenDown: { type: 'boolean' },
  },
  [
    'publicationId',
    'scope',
    'createdAt',
    'expiresAt',
    'passwordProtected',
    'takenDown',
  ],
);

function publicationWrite(answer: ContractAnswer, status: 200 | 201) {
  if (answer.status === status) return record(answer.body);
  if (answer.status === 403 && record(answer.body).code === 'publishing_off')
    throw new ToolFailure(
      'Your plan does not include publishing. On Tidy Notebook cloud, publishing requires Standard or Pro.',
    );
  const messages: Record<number, string> = {
    400: 'The request is not valid. Check the input and try again.',
    401: 'This account cannot manage published links in this workspace.',
    403: 'This account cannot manage published links in this workspace.',
    404: 'The note, link or workspace is not available.',
    422: 'The link settings are not valid. Check the input and try again.',
    423: 'This account is locked. Open the application to unlock it.',
  };
  throw new ToolFailure(
    messages[answer.status] ??
      'The server cannot change the published link. Check publishing in the application.',
  );
}

const listPublishedLinks = readTool(
  {
    name: 'list_published_links',
    description:
      'List published link records in a workspace where you are an owner or admin. The records omit share URLs. Pass nextOffset as offset for the next page.',
    inputSchema: objectSchema(
      { workspaceId: idSchema, limit: limitSchema, offset: offsetSchema },
      ['workspaceId'],
    ),
    outputSchema: objectSchema(
      { links: arraySchema(publication), nextOffset: nextOffsetSchema },
      ['links', 'nextOffset'],
    ),
  },
  ['listPublishedLinks'],
  async (input, call) => {
    const answer = await readContract(call, 'listPublishedLinks', {
      params: { workspaceId: text(input, 'workspaceId') },
    });
    return offsetPage(
      rows(answer, 'links'),
      number(input, 'offset', 0),
      pageLimit(input),
      'links',
    );
  },
);

const revokePublishedLink = writeTool(
  {
    name: 'revoke_published_link',
    description:
      'Stop reader access through one published link. Give the workspaceId and the ID of the published link as publicationId. Requires an owner or admin.',
    inputSchema: objectSchema(
      { workspaceId: idSchema, publicationId: idSchema },
      ['workspaceId', 'publicationId'],
    ),
    outputSchema: objectSchema({ removed: { const: true } }, ['removed']),
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  ['revokePublishedLink'],
  async (input, call) =>
    publicationWrite(
      await call('revokePublishedLink', {
        params: {
          workspaceId: text(input, 'workspaceId'),
          publicationId: text(input, 'publicationId'),
        },
      }),
      200,
    ),
);

export function publicationTools(readerOrigin: string) {
  const publishNote = writeTool(
    {
      name: 'publish_note',
      description:
        'Publish one note and return its share URL once. Anyone with the link can read the note unless a password is set. A reader can keep a copy. Requires an owner or admin and publishing access. On Tidy Notebook cloud, publishing requires Standard or Pro.',
      inputSchema: objectSchema(
        {
          workspaceId: idSchema,
          fileId: idSchema,
          expiresAt: dateTime,
          password: { type: 'string', ...passwordBounds },
        },
        ['workspaceId', 'fileId'],
      ),
      outputSchema: objectSchema(
        { publicationId: idSchema, url: { type: 'string', format: 'uri' } },
        ['publicationId', 'url'],
      ),
      annotations: {
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    ['createPublishedLink'],
    async (input, call) => {
      const { expiresAt, password } = input;
      const answer = publicationWrite(
        await call('createPublishedLink', {
          params: { workspaceId: text(input, 'workspaceId') },
          body: {
            scope: { kind: 'note', fileId: text(input, 'fileId') },
            ...(expiresAt === undefined ? {} : { expiresAt }),
            ...(password === undefined ? {} : { password }),
          },
        }),
        201,
      );
      const token = encodeURIComponent(text(answer, 'token'));
      return {
        publicationId: text(record(answer.link), 'publicationId'),
        url: new URL(`/published/${token}`, readerOrigin).href,
      };
    },
  );
  return [publishNote, listPublishedLinks, revokePublishedLink];
}
