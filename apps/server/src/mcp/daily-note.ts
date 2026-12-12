import {
  calendarClockAt,
  dailyNotePath,
  newNoteTemplateText,
  parseCalendarDate,
} from '@tidynotebook/core';
import type { ContractCall } from './registry.ts';
import {
  noteIdentity,
  nullableText,
  objectSchema,
  readContract,
  readContractAnswer,
  record,
  rows,
  text,
  ToolFailure,
} from './read-support.ts';

export const dailyTargetSchema = objectSchema({
  date: {
    type: 'string',
    format: 'date',
    description:
      'Date in YYYY-MM-DD form. The default is today in the time zone of the account.',
  },
  timeZone: {
    type: 'string',
    minLength: 1,
    maxLength: 100,
    description:
      'IANA time zone for today and template times. The default is the time zone saved in the account, or UTC if none is saved.',
  },
});

export const dailyNoteOperations = [
  'getDailyNoteSettings',
  'getAccount',
  'listFiles',
  'getFile',
  'createFile',
] as const;

export async function readZone(call: ContractCall): Promise<string> {
  const account = await readContract(call, 'getAccount');
  const tasks = record(account.preferences).tasks;
  return tasks === undefined
    ? 'UTC'
    : (nullableText(record(tasks), 'timeZone') ?? 'UTC');
}

export async function dailyNoteTarget(
  call: ContractCall,
  workspaceId: string,
  selector: unknown,
) {
  const input = record(selector);
  const settings = await readContract(call, 'getDailyNoteSettings', {
    params: { workspaceId },
  });
  const zone =
    typeof input.timeZone === 'string' ? input.timeZone : await readZone(call);
  const instant = new Date();
  let clock: ReturnType<typeof calendarClockAt>;
  try {
    clock = calendarClockAt(instant, zone);
  } catch (error) {
    if (error instanceof RangeError)
      throw new ToolFailure('Use an IANA time zone such as Asia/Kolkata.');
    throw error;
  }
  const date =
    typeof input.date === 'string' ? parseCalendarDate(input.date) : clock.date;
  if (date === null)
    throw new ToolFailure('Use a valid date in YYYY-MM-DD form.');

  const path = dailyNotePath(date, {
    folder: text(settings, 'folder'),
    format: text(settings, 'format'),
  });
  return {
    path,
    instant,
    date,
    zone,
    templateId: nullableText(settings, 'templateFileId'),
  };
}

export async function findDailyNote(
  call: ContractCall,
  workspaceId: string,
  path: string,
) {
  const page = await readContract(call, 'listFiles', {
    params: { workspaceId },
    query: { path, limit: 1 },
  });
  const file = rows(page, 'files')[0];
  if (file === undefined) return null;
  if (file.kind !== 'note')
    throw new ToolFailure(
      'Another file uses the daily note path. Choose a different date or change the daily note settings.',
    );
  return {
    ...noteIdentity(workspaceId, file),
    version: text(file, 'headRevisionId'),
    deleted: false,
    changed: false,
  };
}

export async function dailyNoteText(
  call: ContractCall,
  workspaceId: string,
  target: Awaited<ReturnType<typeof dailyNoteTarget>>,
): Promise<string> {
  if (target.templateId === null) return '';
  const answer = await call('getFile', {
    params: { workspaceId, fileId: target.templateId },
    query: { content: 'text' },
  });
  if (answer.status === 404 || answer.status === 410) return '';
  const file = readContractAnswer(answer);
  if (file.kind !== 'note' || file.head === null) return '';
  return newNoteTemplateText(
    text(record(file.head), 'text'),
    target.path,
    target.instant,
    target.date,
    target.zone,
  );
}
