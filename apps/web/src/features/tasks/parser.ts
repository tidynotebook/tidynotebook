import { useEffect, useState } from 'react';
import { loadTaskParser } from '@notesapp/core';

type Parser = Awaited<ReturnType<typeof loadTaskParser>>;

export function useTaskParser(): { parser: Parser | null; failed: boolean } {
  const [parser, setParser] = useState<Parser | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void loadTaskParser()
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
