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
  readContractAnswer,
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
    folderLeftAt: { anyOf: [dateTime, { type: 'null' }] },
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

function publicationWrite(answer: ContractAnswer) {
  if (answer.status === 200) return record(answer.body);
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
      'List published link records for workspaceId. The records omit share URLs. A link with passwordProtected false or with a folderLeftAt time is closed and opens nothing. No tool makes a link: tell the user to open the note in the Tidy Notebook app, select Publish and set a password. Pass nextOffset as offset for the next page. Refuses access if you are not a workspace owner or admin.',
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
    const reply = await call('listPublishedLinks', {
      params: { workspaceId: text(input, 'workspaceId') },
    });
    if (reply.status === 403)
      throw new ToolFailure(
        'Only an owner or an admin of the workspace can list its published links.',
      );
    const answer = readContractAnswer(reply);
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
    ),
);

export const publicationTools = [listPublishedLinks, revokePublishedLink];
