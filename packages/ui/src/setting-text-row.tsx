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
  /** `exact` is for a text that the device must not correct. */
  readonly inputType?: 'text' | 'exact' | undefined;
  readonly autoComplete?: string | undefined;
};

/** The draft of one value, which is `null` while the field shows the value. */
function useDraft({
  value,
  problemOf,
  onSave,
}: Pick<SettingTextRowProps, 'value' | 'problemOf' | 'onSave'>) {
  const field = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [work, setWork] = useState<'' | 'Saving' | 'Saved'>('');
  const typed = useRef<string | null>(null);
  const saving = useRef(false);
  const type = (text: string | null): void => {
    typed.current = text;
    setDraft(text);
    setError('');
    setWork((now) => (now === 'Saved' ? '' : now));
  };

  const save = async (): Promise<void> => {
    const text = typed.current;
    if (text === null || saving.current) return;
    const next = text.trim();
    if (next === value) {
      type(null);
      return;
    }
    const problem = problemOf(next);
    setError(problem);
    if (problem !== '') return;
    saving.current = true;
    setWork('Saving');
    const failure = await onSave(next);
    saving.current = false;
    setWork('');
    if (typed.current !== text) {
      // The person typed on while the text was on its way.
      if (document.activeElement !== field.current) void latest.current();
      return;
    }
    if (failure === '') type(null);
    setError(failure);
    setWork(failure === '' ? 'Saved' : '');
  };

  const latest = useRef(save);
  latest.current = save;
  // A page that closes, for example with Back on a phone, takes the focus from
  // the field with no event.
  useEffect(() => () => void latest.current(), []);
  useEffect(() => {
    if (work !== 'Saved') return;
    const timer = setTimeout(setWork, savedTime, '');
    return () => clearTimeout(timer);
  }, [work]);
  return { field, draft, error, work, type, save };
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
  const { field, draft, error, work, type, save } = useDraft(rest);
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
        type(null);
      }}
    >
      <div className="flex w-full min-w-0 items-start gap-4 narrow-coarse:flex-col narrow-coarse:gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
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
            onBlur={() => void save()}
          />
          <FieldNote id={id} hint={hint} error={error} canFail oneLine />
          <span role="status" className="sr-only">
            {work}
          </span>
        </div>
      </div>
    </Form>
  );
}
