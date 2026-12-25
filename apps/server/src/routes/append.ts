/**
 * Handlers that add lines to a note, or to the daily note of a date.
 *
 * Both call the one use case `appendText`, and so does the MCP tool
 * `append_to_note`, through these operations. Only the text is required, so a
 * phone shortcut or one `curl` line can send it.
 */
import { randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  appendText,
  calendarClockAt,
  parseCalendarDate,
  readPreferences,
  requestDigest,
  type Actor,
  type AppendInput,
  type CalendarDate,
  type WorkspaceAdminStore,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { requireActor } from '../auth/actor.ts';
import { noteSection, NoteStateFailure } from '../mcp/note-sections.ts';
import { RequestContractError, unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { readProperty } from '../values.ts';
import { unwrap } from './accounts.ts';
import { answerAccepted, readOptionalText, readText } from './files.ts';

function refused(path: string, message: string): never {
  throw new RequestContractError('body', [{ path, message }]);
}

/** Finds the end of the section that a request names, if it names one. */
export function sectionEnd(body: unknown): Pick<AppendInput, 'sectionEnd'> {
  const heading = readOptionalText(body, 'heading');
  const occurrence = readProperty(body, 'headingOccurrence');
  const number = typeof occurrence === 'number' ? occurrence : undefined;
  if (heading === null)
    return number === undefined
      ? {}
      : refused('/headingOccurrence', 'Give heading with headingOccurrence.');
  return {
    sectionEnd: (source) => {
      try {
        return noteSection(source, heading, number, true).end;
      } catch (error) {
        if (error instanceof NoteStateFailure) return null;
        throw error;
      }
    },
  };
}

/** The date that a request names, or today in the zone. */
export function dailyDate(
  named: string | null,
  instant: Date,
  timeZone: string,
): CalendarDate {
  let today: CalendarDate;
  try {
    today = calendarClockAt(instant, timeZone).date;
  } catch (error) {
    if (error instanceof RangeError)
      refused('/timeZone', 'Give an IANA time zone, such as Asia/Kolkata.');
    throw error;
  }
  return (
    (named === null ? today : parseCalendarDate(named)) ??
    refused('/date', 'Give a date of the calendar, such as 2030-01-31.')
  );
}

/** Builds the handlers that add lines to a note. */
export function createAppendHandlers(
  store: WorkspaceStore,
  accounts: WorkspaceAdminStore,
): HandlerMap {
  async function accountZone(actor: Actor): Promise<string> {
    const { tasks } = unwrap(await readPreferences(accounts, actor));
    return tasks.timeZone ?? 'UTC';
  }

  async function append(
    request: FastifyRequest,
    reply: FastifyReply,
    operation: 'appendToNote' | 'appendToDailyNote',
    target: AppendInput['target'],
    params: Readonly<Record<string, string>>,
  ): Promise<HandlerResult> {
    const { body } = request;
    const accepted = await appendText(
      store,
      requireActor(request).actor,
      {
        workspaceId: readText(request.params, 'workspaceId'),
        target,
        text: readText(body, 'text'),
        ...sectionEnd(body),
        revisionId: readOptionalText(body, 'revisionId') ?? randomUUID(),
        ids: {
          mutationId: readOptionalText(body, 'mutationId') ?? randomUUID(),
          deviceId: readOptionalText(body, 'deviceId') ?? 'api',
          clientTime: new Date().toISOString(),
        },
      },
      await requestDigest(operation, params, body),
    );
    return answerAccepted(reply, unwrapDomain(accepted), 200);
  }

  return {
    appendToNote: (request, reply) => {
      const workspaceId = readText(request.params, 'workspaceId');
      const fileId = readText(request.params, 'fileId');
      return append(
        request,
        reply,
        'appendToNote',
        { fileId },
        { workspaceId, fileId },
      );
    },

    appendToDailyNote: async (request, reply) => {
      const workspaceId = readText(request.params, 'workspaceId');
      const instant = new Date();
      const timeZone =
        readOptionalText(request.body, 'timeZone') ??
        (await accountZone(requireActor(request).actor));
      return append(
        request,
        reply,
        'appendToDailyNote',
        {
          date: dailyDate(
            readOptionalText(request.body, 'date'),
            instant,
            timeZone,
          ),
          instant,
          timeZone,
          newFileId: randomUUID(),
        },
        { workspaceId },
      );
    },
  };
}
