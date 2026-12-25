/**
 * Adds lines to a note, or to the daily note of a date.
 *
 * The caller names no version. The note is read and written in one
 * transaction under the workspace lock, so the lines go after everything that
 * the note holds then, and two requests at one moment both keep their lines.
 *
 * A daily note that does not exist yet is made in the same transaction, from
 * the template of the actor. The second of two requests at one moment thus
 * finds the note of the first.
 */
import type { CalendarDate } from '../dates/calendar.ts';
import { defaultDailyNoteSettings } from '../daily-notes/model.ts';
import { dailyNotePath } from '../daily-notes/path.ts';
import { isTemplateNote } from '../daily-notes/settings.ts';
import { authorize, type Actor } from '../identity/actor.ts';
import { newNoteTemplateText } from '../templates/template.ts';
import { acceptWithDocuments } from './documents.ts';
import {
  fail,
  ok,
  type AcceptedChangeset,
  type ChangesetInput,
  type Result,
} from './model.ts';
import {
  createFileChangeset,
  updateFileChangeset,
  workspaceText,
  type SubmissionIds,
} from './operations.ts';
import type {
  FileRecord,
  WorkspaceStore,
  WorkspaceTransaction,
} from './ports.ts';
import { replayedOutcome } from './replay.ts';

/** The daily note of one date, and what a new one needs. */
export type DailyTarget = {
  readonly date: CalendarDate;
  /** The moment and the zone of the times in the template. */
  readonly instant: Date;
  readonly timeZone: string;
  /** The identifier of the note when this request makes it. */
  readonly newFileId: string;
};

export type AppendInput = {
  readonly workspaceId: string;
  readonly target: { readonly fileId: string } | DailyTarget;
  readonly text: string;
  /**
   * The end of the section that gets the lines, or `null` when the note does
   * not name one section. Absent, the lines go to the end of the note.
   */
  readonly sectionEnd?: (source: string) => number | null;
  readonly revisionId: string;
  readonly ids: SubmissionIds;
};

/** The text with `lines` at an offset, each of them a whole line. */
export function insertLines(
  source: string,
  lines: string,
  offset: number,
): string {
  const before = source.slice(0, offset);
  const after = source.slice(offset);
  const start = before === '' || /[\r\n]$/.test(before) ? '' : '\n';
  const end = after === '' || /[\r\n]$/.test(lines) ? '' : '\n';
  return before + start + lines + end + after;
}

/** The text of a live note, with the version that holds it. */
type NoteNow = {
  readonly file: FileRecord;
  readonly head: string;
  readonly epoch: number;
  readonly text: string;
};

/** What a new note starts from. */
type NewNote = { readonly path: string; readonly text: string };

async function noteNow(
  tx: Pick<WorkspaceTransaction, 'revision'>,
  file: FileRecord,
): Promise<NoteNow | null> {
  if (file.kind !== 'note' || file.deleted || file.headRevisionId === null)
    return null;
  const revision = await tx.revision(file.headRevisionId);
  return revision === null || revision.text === null
    ? null
    : {
        file,
        head: revision.revisionId,
        epoch: revision.epoch ?? 1,
        text: revision.text,
      };
}

/** The reads that find the daily note of a date. */
type DailyReads = Pick<
  WorkspaceTransaction,
  'dailyNoteSettings' | 'file' | 'listFiles' | 'revision'
>;

/** The daily note of a date, or the path and the text of a new one. */
export async function dailyNoteFor(
  tx: DailyReads,
  { date, instant, timeZone }: DailyTarget,
): Promise<Result<NoteNow | NewNote>> {
  const settings = (await tx.dailyNoteSettings()) ?? defaultDailyNoteSettings;
  const path = dailyNotePath(date, settings);
  const page = await tx.listFiles({
    path,
    cursor: null,
    limit: 1,
    sort: 'path',
  });
  const file = page.files[0];
  if (file !== undefined) {
    const now = await noteNow(tx, file);
    return now === null ? fail('path_conflict', [file.fileId]) : ok(now);
  }
  const template =
    settings.templateFileId === null
      ? null
      : await tx.file(settings.templateFileId);
  const source =
    template !== null && isTemplateNote(template)
      ? await noteNow(tx, template)
      : null;
  return ok({
    path,
    text: newNoteTemplateText(source?.text, path, instant, date, timeZone),
  });
}

/** Adds lines to one note. Only the workspace decides where they go. */
export async function appendText(
  store: WorkspaceStore,
  actor: Actor,
  input: AppendInput,
  digest: string,
): Promise<Result<AcceptedChangeset>> {
  const { workspaceId, target, revisionId, ids } = input;
  return store.transact<Result<AcceptedChangeset>>(
    actor,
    workspaceId,
    async (tx) => {
      const role = await tx.role();
      if (role === null) return fail('forbidden');
      const permitted = authorize(actor, workspaceId, role, 'write');
      if (!permitted.ok) return permitted;

      const receipt = await tx.receipt(ids.mutationId, actor.accountId);
      if (receipt !== null)
        return receipt.digest === digest && receipt.outcome !== null
          ? ok(replayedOutcome(receipt.outcome))
          : fail('mutation_reused');

      let note: NoteNow | NewNote;
      if ('fileId' in target) {
        const { fileId } = target;
        if ((await tx.purgedFiles([fileId])).length > 0)
          return fail('purged', [fileId]);
        const file = await tx.file(fileId);
        const now = file === null ? null : await noteNow(tx, file);
        if (now === null) return fail('not_found', [fileId]);
        note = now;
      } else {
        const daily = await dailyNoteFor(tx, target);
        if (!daily.ok) return daily;
        note = daily.value;
      }

      const offset =
        input.sectionEnd === undefined
          ? note.text.length
          : input.sectionEnd(note.text);
      if (offset === null)
        return fail(
          'heading_not_found',
          'file' in note ? [note.file.fileId] : [],
        );
      const text = insertLines(note.text, input.text, offset);
      const shared = { workspaceId, revisionId, message: null, ids };

      let changeset: ChangesetInput;
      if ('file' in note) {
        const { fileId, path } = note.file;
        changeset = updateFileChangeset({
          ...shared,
          fileId,
          expectedHead: note.head,
          path,
          content: workspaceText(text, note.epoch),
          deleted: false,
        });
      } else {
        if ('fileId' in target) return fail('not_found');
        changeset = createFileChangeset({
          ...shared,
          fileId: target.newFileId,
          path: note.path,
          content: workspaceText(text, 1),
        });
      }
      return acceptWithDocuments(store.documents, tx, actor, changeset, digest);
    },
  );
}
