import { useEffect, useState } from 'react';
import { loadTaskParser } from '@tidynotebook/core';

export type TaskParser = Awaited<ReturnType<typeof loadTaskParser>>;

let loadedParser: TaskParser | null = null;

async function loadParser(): Promise<TaskParser> {
  loadedParser = await loadTaskParser();
  return loadedParser;
}

/** Loads the parser before an editor, so the editor shows at once. */
export async function prepareTaskParser(): Promise<void> {
  await loadParser();
}

export const loadedTaskParser = (): TaskParser | null => loadedParser;

export function useTaskParser(): {
  parser: TaskParser | null;
  failed: boolean;
} {
  const [parser, setParser] = useState<TaskParser | null>(loadedParser);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (loadedParser) {
      setParser(loadedParser);
      return;
    }
    let live = true;
    void loadParser()
      .then((module) => {
        if (live) setParser(module);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);
  return { parser, failed };
}

export function localDateOrder(instant: number): 'mdy' | 'dmy' {
  const parts = new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'numeric',
  }).formatToParts(instant);
  return parts.find((part) => part.type === 'day' || part.type === 'month')
    ?.type === 'month'
    ? 'mdy'
    : 'dmy';
}
