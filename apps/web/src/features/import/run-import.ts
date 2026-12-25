/** One import, from its start to its report or to the preview again. */
import { listFiles } from '@tidynotebook/api-client';
import { archiveBytesAllowed } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { fileListPageSize, loadNoteList } from '../../lib/file-load.ts';
import {
  importResultSentence,
  type ImportResult,
} from '../../lib/import-result.ts';
import {
  cancelImport,
  importAll,
  ImportCancellationPendingError,
  ResumableImportError,
  resumeImport,
  transferFailureMessage,
} from '../export/export.ts';
import {
  planImport,
  withReasons,
  type ImportChoices,
  type LeftFile,
} from './plan.ts';
import { prepareImport, tooLarge } from './prepare.ts';
import { tasksSentence, type TaskSender } from './send-tasks.ts';
import type { ImportPreview, ImportState } from './use-import.ts';

const moreNames =
  'More names are in the workspace now. Look at the choices, then import again.';
const maybeStored =
  'The import was cancelled, but some files can be in the workspace already. Look at the choices before you import again.';

/**
 * Each path in use: the notes and the images on the server, and the names that
 * wait on this device.
 */
export async function pathsInUse(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
): Promise<readonly string[]> {
  const waiting =
    store === null || accountId === null
      ? []
      : await store.listHeldPaths(accountId, workspaceId);
  const { files } = await loadNoteList<{ readonly path: string }>(
    async (cursor) => {
      const { data } = await listFiles({
        path: { workspaceId },
        query: {
          ...(cursor === null ? {} : { cursor }),
          limit: fileListPageSize,
          sort: 'path',
        },
      });
      if (data === undefined)
        throw new Error(
          'The names in this workspace did not load. Check the connection, then try again.',
        );
      return data;
    },
  );
  return [...waiting, ...files].map((file) => file.path);
}

const noFiles: ImportResult = {
  notes: 0,
  attachments: 0,
  skipped: { files: 0, kinds: [] },
};

function resultSentence(
  result: ImportResult,
  sender: TaskSender | undefined,
  here: boolean,
): string {
  const sentence = [
    ...(result === noFiles ? [] : [importResultSentence(result)]),
    ...(sender === undefined
      ? []
      : [tasksSentence(sender.report(), sender.total)]),
  ].join(' ');
  return here
    ? sentence
    : `${sentence} They are in the workspace where you started the import.`;
}

export type ImportRunContext = {
  readonly preview: ImportPreview;
  readonly choices: ImportChoices;
  /** Adds the to-dos of an export, when the person wants them. */
  readonly sender?: TaskSender | undefined;
  readonly workspaceId: string;
  readonly signal: AbortSignal;
  /** The names in use now. */
  readonly readNames: () => Promise<readonly string[]>;
  /** Whether the workspace of this import is still the open one. */
  readonly isOpen: () => boolean;
  readonly requestSync: () => void;
  readonly show: (state: ImportState) => void;
  readonly prepare?: typeof prepareImport;
};

export async function runImport({
  preview,
  choices,
  sender,
  workspaceId,
  signal,
  readNames,
  isOpen,
  requestSync,
  show,
  prepare = prepareImport,
}: ImportRunContext): Promise<void> {
  let left: readonly LeftFile[] = [];
  let shown = preview;
  let sentAll = false;
  const running = (
    phase: 'prepare' | 'send' | 'store' | 'tasks' | 'stop',
    done = 0,
    total = 0,
  ) => show({ step: 'running', phase, done, total });

  /** A preview belongs to one workspace, and a person can change to another. */
  const back = (held: readonly string[], problem: string) =>
    show(isOpen() ? { ...shown, held, problem } : { step: 'choose', problem });

  /** The preview again, with the names that the workspace has now. */
  async function backWithNames(problem: string): Promise<void> {
    requestSync();
    back(await readNames().catch(() => preview.held), problem);
  }

  /** The to-dos come after the notes, which are in the workspace now. */
  async function addTasks(result: ImportResult): Promise<void> {
    const end = () => {
      requestSync();
      const sentence = resultSentence(result, sender, isOpen());
      show({ step: 'done', sentence, left });
    };
    if (sender === undefined) {
      end();
      return;
    }
    try {
      running('tasks', 0, sender.total);
      await sender.send((done) => running('tasks', done, sender.total), signal);
      end();
    } catch {
      if (signal.aborted) {
        end();
        return;
      }
      requestSync();
      show({
        step: 'failed',
        problem: `${result === noFiles ? '' : 'Your notes are in the workspace. '}Some tasks are not there yet. Check the connection, then try again.`,
        retry: 'tasks',
        run: () => void addTasks(result),
        cancel: end,
      });
    }
  }

  async function finish(
    work: () => Promise<ImportResult | void>,
  ): Promise<void> {
    try {
      const result = await work();
      if (result === undefined) {
        await backWithNames(sentAll ? maybeStored : '');
        return;
      }
      await addTasks(result);
    } catch (error) {
      const problem = transferFailureMessage(error);
      if (error instanceof ImportCancellationPendingError) {
        const run = () => {
          running('stop');
          void finish(error.retryCancellation);
        };
        show({ step: 'failed', problem, retry: 'cancel', run, cancel: run });
      } else if (error instanceof ResumableImportError) {
        show({
          step: 'failed',
          problem,
          retry: 'import',
          run: () => {
            running('store');
            void finish(
              error.retry ?? (() => resumeImport(workspaceId, error.importId)),
            );
          },
          cancel: () => {
            running('stop');
            void finish(() => cancelImport(workspaceId, error.importId));
          },
        });
      } else if (signal.aborted) back(preview.held, '');
      else await backWithNames(problem);
    }
  }

  running('prepare');
  await finish(async () => {
    const { files } = preview.source;
    const plan = planImport(files, await readNames(), choices);
    if (plan.sameNames > planImport(files, preview.held, choices).sameNames)
      throw new Error(moreNames);
    if (!archiveBytesAllowed(plan.bytes)) throw new Error(tooLarge);
    const prepared = await prepare(plan, signal, (done) =>
      running('prepare', done, plan.files.length),
    );
    left = prepared.left;
    signal.throwIfAborted();
    if (prepared.notes + prepared.pictures === 0) {
      if (sender !== undefined) return noFiles;
      const { source } = preview;
      shown = {
        ...preview,
        source: { ...source, files: withReasons(source.files, left) },
      };
      throw new Error('None of these files can come in.');
    }
    const { archive } = prepared;
    return importAll(workspaceId, archive, {
      signal,
      onProgress: (sent) => {
        sentAll = sent === archive.size;
        running(sentAll ? 'store' : 'send', sent, archive.size);
      },
    });
  });
}
