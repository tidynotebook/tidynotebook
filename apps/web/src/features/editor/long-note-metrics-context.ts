import type { NoteMetrics } from './note-metrics.ts';
import { createContext, useContext } from 'react';

export type LongNoteMetrics = {
  /** Whether the worker also reads the headings. */
  readonly long: boolean;
  readonly metrics?: NoteMetrics | undefined;
  readonly current: boolean;
};

export const Context = createContext<LongNoteMetrics | null>(null);

export const SelectedWordCount = createContext<number | null | undefined>(
  undefined,
);

export function useLongNoteMetrics(): LongNoteMetrics | null {
  return useContext(Context);
}

export function useSelectedWordCount(): number | null | undefined {
  return useContext(SelectedWordCount);
}
