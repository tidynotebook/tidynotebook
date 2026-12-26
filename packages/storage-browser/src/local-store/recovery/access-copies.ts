import { Dexie, type Table } from 'dexie';
import { contentDigest } from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import { LocalStorageError, type AccessRecoveryCopy } from '@tidynotebook/sync';
import type { FileRow } from '../../database.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validateContent,
  validateDraft,
  validateRecovery,
} from '../../migrations.ts';
import { notesWithUnversionedWork, readDocumentRow } from '../documents.ts';
import { withDraftWork } from '../draft-work.ts';
import { lostTaskRows } from '../lost-task-rows.ts';
import { creationOf } from '../refused-returns.ts';
import {
  draftHoldsWork,
  matchesPartition,
  unknownPath,
  type LocalStoreContext,
} from '../shared.ts';

/** Adds a copy, or with `new text` only when no copy has its text yet. */
type AddCopy = (copy: AccessRecoveryCopy, only?: 'new text') => void;

function matchesAcceptedText(
  file: FileRow | null,
  path: string,
  text: string,
): Promise<boolean> {
  if (file?.acceptedPath !== path || file.acceptedHeadDigest === null)
    return Promise.resolve(false);
  // The cached document can include live text or other work beyond this head.
  return Dexie.waitFor(contentDigest(text)).then(
    (digest) => digest === file.acceptedHeadDigest,
  );
}

/** The drafts whose text the server does not hold. */
async function addDrafts(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  add: AddCopy,
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  for (const raw of await tables.drafts.toArray()) {
    const draft = validateDraft(raw);
    if (!matchesPartition(ctx, draft, accountId, workspaceId)) continue;
    const stored = await tables.acceptedFiles.get([
      serverOrigin,
      accountId,
      workspaceId,
      draft.fileId,
    ]);
    const file = stored === undefined ? null : validateAcceptedFile(stored);
    const document = await readDocumentRow(tables, {
      serverOrigin,
      accountId,
      workspaceId,
      fileId: draft.fileId,
    });
    const joined =
      document === null ? null : (withDraftWork(document, [draft]) ?? document);
    const isAccepted =
      !(await draftHoldsWork(ctx, draft, file)) ||
      (!draft.deleted &&
        (await matchesAcceptedText(file, draft.path, draft.text)));
    if (isAccepted && joined === document) continue;
    const text = joined === null ? draft.text : readDocumentText(joined.bytes);
    add({ identity: draft.workingCopyId, path: draft.path, text });
    if (text !== draft.text && !isAccepted)
      add({
        identity: draft.workingCopyId,
        path: draft.path,
        text: draft.text,
      });
  }
}

/** The versions that the server has not accepted. */
async function addCheckpoints(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  add: AddCopy,
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  for (const raw of await tables.checkpoints.toArray()) {
    const checkpoint = validateCheckpoint(raw);
    if (
      !matchesPartition(ctx, checkpoint, accountId, workspaceId) ||
      checkpoint.accepted ||
      checkpoint.deleted
    )
      continue;
    const stored = await tables.contents.get([
      serverOrigin,
      accountId,
      workspaceId,
      checkpoint.digest,
    ]);
    if (stored === undefined)
      throw new LocalStorageError('corrupt', 'a pending copy has no content');
    const content = validateContent(stored);
    if (content.text !== null)
      add({
        identity: checkpoint.revisionId,
        path: checkpoint.path,
        text: content.text,
      });
  }
}

/** The texts of the recovery area. */
async function addKeptTexts(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  add: AddCopy,
): Promise<void> {
  const { tables } = ctx;
  for (const raw of await tables.recovery.toArray()) {
    const copy = validateRecovery(raw);
    if (matchesPartition(ctx, copy, accountId, workspaceId))
      add({ identity: copy.recoveryId, path: copy.path, text: copy.text });
  }
}

/** The unsent work of live documents. */
async function addDocuments(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  add: AddCopy,
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  for (const fileId of await notesWithUnversionedWork(
    tables,
    serverOrigin,
    accountId,
    workspaceId,
  )) {
    const row = await readDocumentRow(tables, {
      serverOrigin,
      accountId,
      workspaceId,
      fileId,
    });
    const file = await tables.acceptedFiles.get([
      serverOrigin,
      accountId,
      workspaceId,
      fileId,
    ]);
    if (row === null) continue;
    const text = readDocumentText(row.bytes);
    if (file === undefined) {
      // A full snapshot left the note out, and it took the name. A draft with
      // the same text still has it.
      add({ identity: fileId, path: unknownPath, text }, 'new text');
      continue;
    }
    const accepted = validateAcceptedFile(file);
    if (!(await matchesAcceptedText(accepted, accepted.path, text)))
      add({ identity: fileId, path: accepted.path, text });
  }
}

/** The task changes that the server has not accepted, or that it lost. */
async function addTaskChanges(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  add: AddCopy,
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  const partition = [serverOrigin, accountId, workspaceId];
  const rowsOf = <Row>(table: Table<Row, [string, string, string, string]>) =>
    table
      .where('[serverOrigin+accountId+workspaceId]')
      .equals(partition)
      .toArray();
  const queue = await rowsOf(tables.taskQueue);
  const titles = new Map(
    (queue.length === 0 ? [] : await rowsOf(tables.tasks)).map(({ task }) => [
      task.id,
      task.title,
    ]),
  );
  for (const { command } of queue)
    if (command.operation === 'createTask')
      titles.set(command.body.id, command.body.title);
  for (const { mutationId, accepted, command } of queue) {
    if (accepted) continue;
    const taskId =
      command.operation === 'createTask'
        ? command.body.id
        : 'taskId' in command
          ? command.taskId
          : '';
    add({
      identity: mutationId,
      path: titles.get(taskId) ?? 'Task change',
      text: JSON.stringify(command, null, 2),
      task: command,
    });
  }
  for (const { lost } of await lostTaskRows(
    tables,
    serverOrigin,
    accountId,
    workspaceId,
  )) {
    const { id, occurrenceId, title } = lost.task;
    add({
      identity: id,
      path: title,
      text: JSON.stringify(lost.task, null, 2),
      // Two reads of the same work must give the same copy.
      task: creationOf(lost.task, '', () => true, {
        mutationId: id,
        id,
        occurrenceId,
      }),
    });
  }
}

/**
 * Every text of one partition that the server does not hold, once each. The
 * caller opens the transaction.
 */
export async function accessCopies(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<AccessRecoveryCopy[]> {
  const copies: AccessRecoveryCopy[] = [];
  const noted = new Set<string>();
  const add: AddCopy = (copy, only) => {
    if (only === 'new text' && copies.some(({ text }) => text === copy.text))
      return;
    const key = JSON.stringify([copy.path, copy.text]);
    if (noted.has(key)) return;
    noted.add(key);
    copies.push(copy);
  };
  await addDrafts(ctx, accountId, workspaceId, add);
  await addCheckpoints(ctx, accountId, workspaceId, add);
  await addKeptTexts(ctx, accountId, workspaceId, add);
  await addDocuments(ctx, accountId, workspaceId, add);
  await addTaskChanges(ctx, accountId, workspaceId, add);
  // A new note starts with an empty version, which holds no words.
  const named = new Set(copies.flatMap(({ path, text }) => (text ? path : [])));
  return copies.filter(({ path, text }) => text || !named.has(path));
}
