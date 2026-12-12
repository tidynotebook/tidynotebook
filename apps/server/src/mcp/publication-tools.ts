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
      "This workspace's plan does not include publishing. On Tidy Notebook cloud, publishing requires Standard or Pro.",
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
      'List published link records for workspaceId. The records omit share URLs. Pass nextOffset as offset for the next page. Refuses access if you are not a workspace owner or admin.',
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
      'Stop reader access through one published link. Give workspaceId and publicationId. Requires a workspace owner or admin. Reports an unavailable link or insufficient access.',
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
        'Publish one note by workspaceId and fileId. Give expiresAt as an optional date and time with a time zone. Returns a share URL once. Anyone with the link can read the note and keep a copy. Create password-protected links in the Tidy Notebook app. Refuses accounts without publishing access or a workspace owner or admin role. On Tidy Notebook cloud, publishing requires Standard or Pro.',
      inputSchema: objectSchema(
        {
          workspaceId: idSchema,
          fileId: idSchema,
          expiresAt: dateTime,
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
      const { expiresAt } = input;
      const answer = publicationWrite(
        await call('createPublishedLink', {
          params: { workspaceId: text(input, 'workspaceId') },
          body: {
            scope: { kind: 'note', fileId: text(input, 'fileId') },
            ...(expiresAt === undefined ? {} : { expiresAt }),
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
    'notes:write',
    'Give workspaceId and fileId and, if needed, expiresAt. Create password-protected links in the Tidy Notebook app.',
  );
  return [
    { ...publishNote, planFeature: 'publishing' as const },
    listPublishedLinks,
    revokePublishedLink,
  ];
}
