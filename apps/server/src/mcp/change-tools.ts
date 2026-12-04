import {
  cursorSchema,
  defaultToolPageSize,
  fits,
  idSchema,
  limitSchema,
  number,
  objectSchema,
  readContractAnswer,
  readTool,
  text,
  ToolFailure,
  tooLarge,
} from './read-support.ts';

const areas = { enum: ['all', 'notes', 'tasks'] };
const dateTime = { type: 'string', format: 'date-time' };

export const listChanges = {
  ...readTool(
    {
      name: 'list_changes',
      description:
        'Read ordered note and task changes in a workspace. Give since as an ISO date and time with a time zone to start from the past. Or pass a saved nextCursor to continue. With neither, save the returned cursor to poll for future changes. Use area notes or tasks to limit the result. Keep using the same area with the cursor.',
      inputSchema: objectSchema(
        {
          workspaceId: idSchema,
          since: dateTime,
          cursor: cursorSchema,
          area: areas,
          limit: limitSchema,
        },
        ['workspaceId'],
      ),
      outputSchema: objectSchema(
        {
          workspaceId: idSchema,
          area: areas,
          changes: { type: 'array', items: { type: 'object' } },
          nextCursor: { type: 'string' },
          hasMore: { type: 'boolean' },
        },
        ['workspaceId', 'area', 'changes', 'nextCursor', 'hasMore'],
      ),
    },
    ['listWorkspaceChanges'],
    async (input, call) => {
      if (input.since !== undefined && input.cursor !== undefined)
        throw new ToolFailure(
          'Use since to start a list or nextCursor to continue it.',
        );
      let limit = number(input, 'limit', defaultToolPageSize);
      for (;;) {
        const answer = await call('listWorkspaceChanges', {
          params: { workspaceId: text(input, 'workspaceId') },
          query: {
            limit,
            ...(typeof input.area === 'string' ? { area: input.area } : {}),
            ...(typeof input.since === 'string' ? { since: input.since } : {}),
            ...(typeof input.cursor === 'string'
              ? { cursor: input.cursor }
              : {}),
          },
        });
        if (answer.status === 410)
          throw new ToolFailure(
            'The change history is out of range. Get a new cursor without since, then list the current items and resume from that cursor.',
          );
        if (answer.status === 400 || answer.status === 422)
          throw new ToolFailure(
            'The time or cursor is invalid. Use a time in the past or nextCursor from the same workspace and area.',
          );
        if (answer.status === 403)
          throw new ToolFailure(
            'This workspace or area is unavailable. Check the connected app grant and workspace access.',
          );
        const page = readContractAnswer(answer);
        if (fits(page)) return page;
        if (limit === 1) tooLarge();
        limit = Math.max(1, Math.floor(limit / 2));
      }
    },
  ),
  alternativeReadScope: 'tasks:read' as const,
};
