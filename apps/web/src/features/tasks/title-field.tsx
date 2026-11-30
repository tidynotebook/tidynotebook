import { Fragment, useLayoutEffect, useRef } from 'react';
import { Stack, fieldClassName } from '@notesapp/ui';
import type { TaskPart } from '@notesapp/core';

export function TaskTitleField({
  line,
  parts,
  change,
  keep,
}: {
  line: string;
  parts: readonly TaskPart[];
  change: (value: string) => void;
  keep: (part: TaskPart) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const highlights = useRef<HTMLDivElement>(null);
  function scroll() {
    if (field.current && highlights.current)
      highlights.current.scrollLeft = field.current.scrollLeft;
  }
  useLayoutEffect(scroll, [line, parts]);
  return (
    <Stack gap={1}>
      <label htmlFor="task-title" className="text-label text-strong">
        Task name
      </label>
      <div className="relative">
        <input
          ref={field}
          id="task-title"
          autoFocus
          required
          autoComplete="off"
          aria-describedby="task-parse-result"
          placeholder="Task name, deadline, or repeat"
          value={line}
          className={fieldClassName()}
          onChange={(e) => change(e.currentTarget.value)}
          onScroll={scroll}
          onClick={(event) => {
            const input = event.currentTarget;
            if (
              input.selectionStart !== input.selectionEnd ||
              event.detail !== 1
            )
              return;
            const marks = highlights.current?.querySelectorAll('mark');
            if (!marks) return;
            for (const [index, mark] of marks.entries()) {
              const rect = mark.getBoundingClientRect();
              const part = parts[index];
              if (
                part &&
                rect.left <= event.clientX &&
                event.clientX < rect.right &&
                rect.top <= event.clientY &&
                event.clientY <= rect.bottom
              ) {
                keep(part);
                return;
              }
            }
          }}
        />
        <div
          ref={highlights}
          aria-hidden="true"
          className={fieldClassName({
            className:
              'bg-transparent! text-transparent! border-transparent! pointer-events-none absolute inset-0 flex items-center overflow-hidden',
          })}
        >
          <span className="whitespace-pre">
            {parts.map((part, index) => (
              <Fragment key={part.start}>
                {line.slice(parts[index - 1]?.end ?? 0, part.start)}
                <mark className="rounded-sm bg-accent-fill/20 text-transparent">
                  {line.slice(part.start, part.end)}
                </mark>
              </Fragment>
            ))}
            {line.slice(parts.at(-1)?.end ?? 0)}
          </span>
        </div>
      </div>
    </Stack>
  );
}
