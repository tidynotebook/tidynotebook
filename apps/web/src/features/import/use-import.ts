/** The steps of one import, from the choice of the files to the report. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { useRequestSync } from '../../app/sync.ts';
import type { ImportChoices, LeftFile } from './plan.ts';
import { pathsInUse, runImport } from './run-import.ts';
import { readSource, type ImportInput, type ImportSource } from './sources.ts';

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

function readingProblem(error: unknown): string {
  return error instanceof Error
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
  const reading = useRef<AbortController | null>(null);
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
      reading.current?.abort();
      const stopper = new AbortController();
      reading.current = stopper;
      show({ step: 'reading' });
      void Promise.all([
        readSource(input, stopper.signal),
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
    void runImport({
      preview,
      choices,
      workspaceId,
      signal: stopper.signal,
      readNames: () => pathsInUse(store, accountId, workspaceId),
      isOpen: () => openWorkspace.current === workspaceId,
      requestSync,
      show,
    });
  }

  const leave = useCallback(() => {
    if (busy.current) return;
    attempt.current += 1;
    reading.current?.abort();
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
