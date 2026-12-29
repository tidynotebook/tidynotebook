import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fieldClassName } from './control-classes.ts';
import { FieldNote } from './field-note.tsx';
import { Form } from './form.tsx';
import { inputSettings, isTouchInput } from './input-focus.ts';
import { listRowClasses } from './list-row-classes.ts';

/** The time that "Saved" stays below the field. */
const savedTime = 4000;

export type SettingTextRowProps = {
  readonly id: string;
  readonly label: string;
  /** What the value is for, at the label at all times. */
  readonly help?: string | undefined;
  /** The value that the server has. */
  readonly value: string;
  /** The line below the field, such as an example of the typed text. */
  readonly hintOf?: ((text: string) => string) | undefined;
  /** Why the text cannot be saved, or an empty text. */
  readonly problemOf: (text: string) => string;
  /** Saves the text and answers with its failure, or an empty text. */
  readonly onSave: (text: string) => Promise<string>;
  /** Receives a text that is not saved when its field is no longer there. */
  readonly onLost: (text: string) => void;
  /** `exact` is for a text that the device must not correct. */
  readonly inputType?: 'text' | 'exact' | undefined;
  readonly autoComplete?: string | undefined;
};

/** The draft of one value, which is `null` while the field shows the value. */
function useDraft({
  value,
  problemOf,
  onSave,
  onLost,
}: Pick<SettingTextRowProps, 'value' | 'problemOf' | 'onSave' | 'onLost'>) {
  const field = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [work, setWork] = useState<'' | 'Saving' | 'Saved'>('');
  const typed = useRef<string | null>(null);
  /** The typed text that is on its way to the server. */
  const sent = useRef<string | null>(null);
  /** The last text that the server took, until `value` moves again. */
  const taken = useRef<string | null>(null);
  /** Whether the person asked to save the later text during a save. */
  const again = useRef(false);
  /** Whether the last save failed. `value` can show its text a moment longer. */
  const failed = useRef(false);
  const gone = useRef(false);
  const type = (text: string | null): void => {
    typed.current = text;
    again.current = false;
    failed.current = false;
    setDraft(text);
    setError('');
    setWork((now) => (now === 'Saved' ? '' : now));
  };

  const save = async (): Promise<void> => {
    const text = typed.current;
    if (text === null) return;
    if (sent.current !== null) {
      again.current = true;
      return;
    }
    const next = text.trim();
    if (next === (taken.current ?? value) && !failed.current) {
      type(null);
      return;
    }
    const problem = problemOf(next);
    setError(problem);
    if (problem !== '') {
      if (gone.current && next !== '') onLost(next);
      return;
    }
    sent.current = text;
    setWork('Saving');
    const failure = await onSave(next);
    sent.current = null;
    if (failure === '') taken.current = next;
    failed.current = failure !== '';
    setWork('');
    if (typed.current !== text) {
      // The person typed on while the text was on its way.
      if (again.current) void latest.current();
      return;
    }
    if (failure === '') type(null);
    else if (gone.current) onLost(next);
    setError(failure);
    setWork(failure === '' ? 'Saved' : '');
  };

  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    taken.current = null;
  }, [value]);
  // A page that closes, for example with Back on a phone, takes the focus from
  // the field with no event.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      void latest.current();
    };
  }, []);
  useEffect(() => {
    if (work !== 'Saved') return;
    const timer = setTimeout(setWork, savedTime, '');
    return () => clearTimeout(timer);
  }, [work]);
  const leave = (): void => {
    // Another window or tab took the focus, and the person comes back.
    if (document.activeElement === field.current || !document.hasFocus())
      return;
    void save();
  };
  // A text on its way cannot come back, so only the later changes go.
  const undo = (): void => type(sent.current);
  return { field, draft, error, work, type, save, leave, undo };
}

/**
 * A short text of Settings that a person changes in its place.
 *
 * The value is always a field, so nothing opens and nothing moves. Enter, or a
 * move to another place, saves it, and Escape brings the saved value back. The
 * line below the field is there at all times: it shows the example, the save
 * and the error.
 */
export function SettingTextRow({
  id,
  label,
  help,
  hintOf,
  inputType,
  autoComplete,
  ...rest
}: SettingTextRowProps): ReactNode {
  const { field, draft, error, work, type, save, leave, undo } = useDraft(rest);
  const text = draft ?? rest.value;
  const hint = work || hintOf?.(text) || '';
  const described = [
    help ? `${id}-help` : '',
    hint ? `${id}-hint` : '',
    error ? `${id}-error` : '',
  ].filter(Boolean);
  return (
    <Form
      column={false}
      gap={0}
      aria-label={label}
      data-dialog-escape={draft === null ? undefined : 'local'}
      data-settings-inline-edit=""
      className={listRowClasses('setting')}
      onSubmit={(event) => {
        event.preventDefault();
        // The keyboard of a phone goes away, and that saves the text.
        if (isTouchInput() && rest.problemOf(text.trim()) === '')
          field.current?.blur();
        else void save();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || draft === null) return;
        event.preventDefault();
        event.stopPropagation();
        undo();
      }}
    >
      <div className="flex w-full min-w-0 items-start gap-4 narrow-coarse:flex-col narrow-coarse:gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <label
            htmlFor={id}
            className="text-body text-strong fine:flex fine:h-control fine:items-center"
          >
            {label}
          </label>
          {help ? (
            <p id={`${id}-help`} className="text-secondary text-muted">
              {help}
            </p>
          ) : null}
        </div>
        <div className="flex w-80 min-w-0 flex-col gap-1 narrow-coarse:w-full">
          <input
            ref={field}
            id={id}
            className={fieldClassName({ invalid: error !== '' })}
            value={text}
            autoComplete={autoComplete}
            enterKeyHint="done"
            {...inputSettings(inputType)}
            aria-invalid={error !== ''}
            aria-describedby={described.join(' ') || undefined}
            onChange={(event) => type(event.target.value)}
            onBlur={leave}
          />
          <FieldNote
            id={id}
            hint={hint}
            error={error}
            canFail
            oneLine
            takesFocus={false}
          />
          <span role="status" className="sr-only">
            {work}
          </span>
        </div>
      </div>
    </Form>
  );
}
