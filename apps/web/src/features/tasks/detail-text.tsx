import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  focusOutlineInset,
  inlineTaskEditBleed,
  inlineTaskEditTarget,
  inlineTextAreaClassName,
} from '@notesapp/ui';
import { TaskDescription } from './description.tsx';
import { taskTextEdit } from './detail-edit.ts';

export function TaskDetailText({
  field,
  value,
  revision,
  readOnly,
  save,
}: {
  field: 'title' | 'description';
  value: string;
  revision: number;
  readOnly: boolean;
  save: (
    fields: { title?: string; description?: string } | undefined,
    revision: number,
  ) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const before = useRef({ value, revision });
  const input = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const savingText = useRef<{ text: string } | null>(null);
  const editing = draft !== null && !readOnly;
  useLayoutEffect(() => {
    if (editing) input.current?.focus({ preventScroll: true });
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  const title = field === 'title';
  const label = title ? 'Task name' : 'Description';
  const type = title ? 'text-title-header text-strong' : 'text-secondary';
  function start() {
    before.current = { value, revision };
    setDraft(value);
  }
  async function finish(exit: 'enter' | 'blur' | 'escape', text: string) {
    restoreFocus.current = exit !== 'blur';
    if (exit !== 'escape' && savingText.current?.text === text) return;
    const attempt = { text };
    savingText.current = attempt;
    const fields = taskTextEdit(field, before.current.value, text, exit);
    const saved = await save(fields, before.current.revision);
    if (savingText.current !== attempt) return;
    savingText.current = null;
    if (saved) setDraft((current) => (current === text ? null : current));
  }

  let content: ReactNode;
  if (editing) {
    content = (
      <textarea
        ref={input}
        aria-label={label}
        aria-required={title || undefined}
        data-dialog-escape="local"
        placeholder={label}
        rows={1}
        maxLength={title ? 500 : 10000}
        value={draft}
        enterKeyHint="done"
        className={`${inlineTextAreaClassName(title ? 'detail-title' : 'description')} ${inlineTaskEditTarget} wrap-anywhere rounded-md bg-hover`}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={(event) => void finish('blur', event.currentTarget.value)}
        onKeyDown={(event) => {
          if (
            event.nativeEvent.isComposing ||
            (!title && event.shiftKey && event.key === 'Enter')
          )
            return;
          if (event.key === 'Escape' || event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            void finish(
              event.key === 'Escape' ? 'escape' : 'enter',
              event.currentTarget.value,
            );
          }
        }}
      />
    );
  } else if (readOnly) {
    content = title ? value : value && <TaskDescription text={value} />;
  } else {
    const buttonClass = `w-full cursor-text rounded-md text-left hover:bg-hover ${inlineTaskEditTarget} ${focusOutlineInset}`;
    content =
      title || !value ? (
        <button
          ref={trigger}
          type="button"
          aria-label={title ? 'Edit task name, ' + value : 'Edit description'}
          className={`${buttonClass} wrap-anywhere ${value ? type : 'text-secondary text-muted'}`}
          onClick={start}
        >
          {value || label}
        </button>
      ) : (
        <div className={`relative flex items-center ${inlineTaskEditTarget}`}>
          <button
            ref={trigger}
            type="button"
            aria-label="Edit description"
            className={`${buttonClass} absolute inset-0`}
            onClick={start}
          />
          <TaskDescription text={value} editable />
        </div>
      );
  }
  if (!readOnly) content = <div className={inlineTaskEditBleed}>{content}</div>;
  return title ? (
    <h2 aria-label={value} className={`min-w-0 flex-1 wrap-anywhere ${type}`}>
      {content}
    </h2>
  ) : (
    content
  );
}
