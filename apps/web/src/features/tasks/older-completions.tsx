import { useLayoutEffect, useRef, useState } from 'react';
import { Button, Notice, Stack } from '@tidynotebook/ui';
import type { CompletionHistory } from './completed.ts';
import type { TaskRow } from './lists.ts';

/** Loads the completions that this device does not hold, one page at a time. */
export function OlderCompletions({
  history,
  rows,
  loading,
  empty,
}: {
  history: CompletionHistory;
  rows: readonly TaskRow[];
  loading: boolean;
  empty: boolean;
}) {
  const [load, setLoad] = useState<{
    focus: boolean;
    ids: readonly string[];
  } | null>(null);
  const [message, setMessage] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const { available, busy, failed } = history;
  useLayoutEffect(() => {
    if (!load || busy) return;
    const loaded = rows.flatMap(({ completion }) =>
      completion && load.ids.includes(completion.id) ? [completion.id] : [],
    );
    if (loaded.length > 0)
      setMessage(
        loaded.length === 1
          ? 'Loaded 1 older completion.'
          : `Loaded ${loaded.length} older completions.`,
      );
    else if (!failed && !available) setMessage('No more older completions.');
    if (
      load.focus &&
      !button.current &&
      document.activeElement === document.body
    ) {
      const first = loaded[0]
        ? document.getElementById(`task-completion-${loaded[0]}`)
        : null;
      const target = first ?? document.querySelector<HTMLElement>('main h1');
      if (target) {
        if (!first) target.tabIndex = -1;
        target.focus();
      }
    }
    setLoad(null);
  }, [available, busy, failed, load, rows]);
  return (
    <>
      {!loading && (available || failed || (load && busy)) && (
        <Stack align={empty ? 'center' : 'start'} gap={0}>
          <Button
            ref={button}
            variant="ghost"
            aria-disabled={busy}
            onClick={(event) => {
              if (busy) return;
              setMessage('');
              setLoad({
                focus: document.activeElement === event.currentTarget,
                ids: history.more(),
              });
            }}
          >
            {busy
              ? 'Loading older completions'
              : failed
                ? 'Try again'
                : 'Load older completions'}
          </Button>
        </Stack>
      )}
      <span role="status" className="sr-only">
        {message}
      </span>
      {failed && (
        <Notice
          tone="problem"
          message="Older completions could not be read. Check the connection and try again."
        />
      )}
    </>
  );
}
