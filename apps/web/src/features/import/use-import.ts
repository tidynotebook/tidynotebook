/** The steps of one import, from the choice of the files to the report. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { listFiles } from '@tidynotebook/api-client';
import { archiveBytesAllowed } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { useRequestSync } from '../../app/sync.ts';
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
import { planImport, type ImportChoices, type LeftFile } from './plan.ts';
import { prepareImport } from './prepare.ts';
import { readSource, type ImportInput, type ImportSource } from './sources.ts';
import { ZipRefusedError } from './zip-reader.ts';

export type ImportPreview = {
  readonly step: 'preview';
  readonly source: ImportSource;
  /** Each path that the workspace has. */
  readonly held: readonly string[];
  readonly problem: string;
};

export type ImportState =
  | { readonly step: 'choose'; readonly problem: string }
  | { readonly step: 'reading' }
  | ImportPreview
  | {
      readonly step: 'running';
      readonly phase: 'prepare' | 'send' | 'store' | 'stop';
      readonly done: number;
      readonly total: number;
    }
  | {
      readonly step: 'failed';
      readonly problem: string;
      /** What the retry does: the import goes on, or its parts go away. */
      readonly retry: 'import' | 'cancel';
      readonly run: () => void;
      readonly cancel: () => void;
    }
  | {
      readonly step: 'done';
      readonly sentence: string;
      readonly left: readonly LeftFile[];
    };

const nothing: ImportState = { step: 'choose', problem: '' };

const tooLarge =
  'These files are too large for one import. Import one folder at a time.';

/**
 * Each path in use: the notes and the images on the server, and the names that
 * wait on this device.
 */
async function pathsInUse(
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

function resultSentence(result: ImportResult, here: boolean): string {
  const sentence = importResultSentence(result);
  return here
    ? sentence
    : `${sentence} They are in the workspace where you started the import.`;
}

function readingProblem(error: unknown): string {
  return error instanceof ZipRefusedError || error instanceof Error
    ? error.message
    : 'The files did not open. Try again.';
}

export type ImportRun = {
  readonly state: ImportState;
  readonly read: (input: ImportInput) => void;
  readonly start: (preview: ImportPreview, choices: ImportChoices) => void;
  readonly stop: () => void;
  /** Forgets everything, unless an import runs or waits for a retry. */
  readonly leave: () => void;
};

export function useImport(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
): ImportRun {
  const requestSync = useRequestSync();
  const [state, setState] = useState<ImportState>(nothing);
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const attempt = useRef(0);
  const openWorkspace = useRef(workspaceId);

  const show = useCallback((next: ImportState): void => {
    busy.current = next.step === 'running' || next.step === 'failed';
    setState(next);
  }, []);

  const read = useCallback(
    (input: ImportInput): void => {
      if (busy.current) return;
      attempt.current += 1;
      const mine = attempt.current;
      show({ step: 'reading' });
      void Promise.all([
        readSource(input),
        pathsInUse(store, accountId, workspaceId),
      ]).then(
        ([source, held]) => {
          if (attempt.current === mine)
            show({ step: 'preview', source, held, problem: '' });
        },
        (error: unknown) => {
          if (attempt.current === mine)
            show({ step: 'choose', problem: readingProblem(error) });
        },
      );
    },
    [store, accountId, workspaceId, show],
  );

  function start(preview: ImportPreview, choices: ImportChoices): void {
    if (busy.current) return;
    const stopper = new AbortController();
    controller.current = stopper;
    let left: readonly LeftFile[] = [];
    const running = (
      phase: 'prepare' | 'send' | 'store' | 'stop',
      done = 0,
      total = 0,
    ) => show({ step: 'running', phase, done, total });

    /** A preview belongs to one workspace, and a person can change to another. */
    const back = () =>
      show(
        openWorkspace.current === workspaceId
          ? { ...preview, problem: '' }
          : nothing,
      );

    async function finish(
      work: () => Promise<ImportResult | void>,
    ): Promise<void> {
      try {
        const result = await work();
        if (result === undefined) back();
        else {
          requestSync();
          const here = openWorkspace.current === workspaceId;
          show({ step: 'done', sentence: resultSentence(result, here), left });
        }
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
                error.retry ??
                  (() => resumeImport(workspaceId, error.importId)),
              );
            },
            cancel: () => {
              running('stop');
              void finish(() => cancelImport(workspaceId, error.importId));
            },
          });
        } else if (stopper.signal.aborted) back();
        else {
          requestSync();
          const held = await pathsInUse(store, accountId, workspaceId).catch(
            () => preview.held,
          );
          show(
            openWorkspace.current === workspaceId
              ? { ...preview, held, problem }
              : { step: 'choose', problem },
          );
        }
      }
    }

    running('prepare');
    void finish(async () => {
      const held = await pathsInUse(store, accountId, workspaceId);
      const plan = planImport(preview.source.files, held, choices);
      if (!archiveBytesAllowed(plan.bytes)) throw new Error(tooLarge);
      const prepared = await prepareImport(plan, stopper.signal, (done) =>
        running('prepare', done, plan.files.length),
      );
      left = prepared.left;
      if (prepared.notes + prepared.pictures === 0)
        throw new Error('None of these files can come in.');
      stopper.signal.throwIfAborted();
      const { archive } = prepared;
      return importAll(workspaceId, archive, {
        signal: stopper.signal,
        onProgress: (sent) =>
          running(sent === archive.size ? 'store' : 'send', sent, archive.size),
      });
    });
  }

  const leave = useCallback(() => {
    if (busy.current) return;
    attempt.current += 1;
    show(nothing);
  }, [show]);

  useEffect(() => {
    if (openWorkspace.current === workspaceId) return;
    openWorkspace.current = workspaceId;
    leave();
  }, [workspaceId, leave]);

  return {
    state,
    read,
    start,
    stop: () => {
      setState((current) =>
        current.step === 'running' ? { ...current, phase: 'stop' } : current,
      );
      controller.current?.abort();
    },
    leave,
  };
}
