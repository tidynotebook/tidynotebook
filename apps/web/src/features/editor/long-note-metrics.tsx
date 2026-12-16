import { markdownGrammarOn } from '@tidynotebook/editor';
import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useActiveNote, useSelectedNoteText } from './active-note.tsx';
import {
  readNoteMetrics,
  wordCount,
  type NoteMetrics,
} from './note-metrics.ts';

const longNoteThreshold = 64 * 1024;
/**
 * A word count parses the whole note. A slow phone parses about 5 KB in the
 * 50 ms of a long task, so a longer count leaves the editor thread.
 */
const longCountThreshold = 8 * 1024;

type Source = string | { readonly length: number; toString(): string };
type Job = { readonly source: Source; readonly outline: boolean };
type Result = Job & { readonly metrics: NoteMetrics };
type LongNoteMetrics = {
  /** Whether the worker also reads the headings. */
  readonly long: boolean;
  readonly metrics?: NoteMetrics | undefined;
  readonly current: boolean;
};

const Context = createContext<LongNoteMetrics | null>(null);
const SelectedWordCount = createContext<number | null | undefined>(undefined);

export function useLongNoteMetrics(): LongNoteMetrics | null {
  return useContext(Context);
}

export function useSelectedWordCount(): number | null | undefined {
  return useContext(SelectedWordCount);
}

function useLongMetrics(
  source: Source | null,
  markdown: boolean,
  threshold: number,
): LongNoteMetrics | null {
  const large = source !== null && source.length >= threshold;
  const long = source !== null && source.length >= longNoteThreshold;
  const outline = long && markdown;
  const post = useRef<(job: Job) => void>(() => {});
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!large) return;
    let worker: Worker | null = null;
    let starting = true;
    let closed = false;
    let running: Job | null = null;
    let pending: Job | null = null;
    const next = (): void => {
      if (starting || running !== null || pending === null) return;
      const job = pending;
      pending = null;
      running = job;
      const request = { text: job.source.toString(), outline: job.outline };
      if (worker === null) {
        finish(readNoteMetrics(request));
        return;
      }
      worker.postMessage(request);
    };
    const finish = (metrics: NoteMetrics): void => {
      const job = running;
      running = null;
      if (job !== null && pending === null)
        startTransition(() => setResult({ ...job, metrics }));
      next();
    };
    const start = async (): Promise<void> => {
      try {
        if (typeof Worker === 'undefined') return;
        const { default: NoteMetricsWorker } =
          await import('./note-metrics-worker.ts?worker');
        if (closed) return;
        worker = new NoteMetricsWorker();
        worker.onmessage = (event: MessageEvent<NoteMetrics>) =>
          finish(event.data);
        worker.onerror = () => {
          worker?.terminate();
          worker = null;
          pending ??= running;
          running = null;
          next();
        };
      } catch {
        worker = null;
      } finally {
        starting = false;
        if (!closed) next();
      }
    };
    void start();
    // Retain only the latest text while the worker is busy.
    post.current = (job) => {
      pending = job;
      next();
    };
    return () => {
      closed = true;
      post.current = () => {};
      worker?.terminate();
    };
  }, [large]);

  useEffect(() => {
    if (!large || source === null) return;
    const timer = window.setTimeout(
      () => post.current({ source, outline }),
      100,
    );
    return () => window.clearTimeout(timer);
  }, [source, outline, large]);

  const current = result?.source === source && result.outline === outline;
  const metrics = result?.metrics;
  return useMemo(
    () => (large ? { long, metrics, current } : null),
    [large, long, metrics, current],
  );
}

/** Keeps long Markdown parses off the editor thread. */
export function LongNoteMetricsScope({
  initialText,
  children,
}: {
  readonly initialText: string;
  readonly children: ReactNode;
}): ReactNode {
  const { view } = useActiveNote();
  const source = view?.state.doc ?? initialText;
  const markdown = view === null || markdownGrammarOn(view.state);
  const metrics = useLongMetrics(source, markdown, longCountThreshold);
  const selection = useSelectedNoteText();
  const selectedMetrics = useLongMetrics(selection, false, longNoteThreshold);
  const selectionCount = useMemo(() => {
    if (selection === null) return undefined;
    if (selectedMetrics === null) return wordCount(selection);
    return selectedMetrics.current ? selectedMetrics.metrics?.count : undefined;
  }, [selection, selectedMetrics]);

  return (
    <Context.Provider value={metrics}>
      <SelectedWordCount.Provider value={selectionCount}>
        {children}
      </SelectedWordCount.Provider>
    </Context.Provider>
  );
}
