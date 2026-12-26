import {
  useContext,
  useEffect,
  useRef,
  type ReactNode,
  type ComponentProps,
} from 'react';
import { FormSubmittedContext } from './form-context.ts';
import { Stack, Inset } from './primitives.tsx';
import { WrapText } from './inline-text.tsx';
import {
  fieldClassName,
  requiredFieldMessage,
  fieldLabelClassName,
} from './control-classes.ts';
import { selectClassName, textAreaClassName } from './form-field-classes.ts';
import { PlusIcon } from './icons.tsx';
import { ChevronDownIcon } from './page-icons.tsx';
import { Button } from './controls.tsx';

/**
 * A labeled field of several lines, for a document that a person writes.
 *
 * It follows `TextField`: the hint stays under it at all times, the error
 * appears under it, and both are its description. A text area keeps the
 * spelling check of the browser off, because a document in Markdown holds
 * marks that are not words.
 */
export function TextAreaField({
  id,
  label,
  value,
  onChange,
  error: suppliedError,
  hint,
  required,
  size,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error?: string | undefined;
  /** The rule of the field, stated under it at all times. */
  readonly hint?: string | undefined;
  readonly required?: boolean | undefined;
  readonly size?: 'growing' | undefined;
}): ReactNode {
  const submitted = useContext(FormSubmittedContext);
  const error =
    suppliedError ||
    (submitted && required && value.trim() === ''
      ? requiredFieldMessage(typeof label === 'string' ? label : 'value')
      : '');
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const hasError = error !== undefined && error !== '';
  const hasHint = hint !== undefined && hint !== '';
  const described = [hasHint ? hintId : '', hasError ? errorId : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className="ui-field-group flex flex-col gap-2">
      <label className={fieldLabelClassName} htmlFor={id}>
        {label}
      </label>
      <div className="flex flex-col gap-1">
        <textarea
          id={id}
          className={textAreaClassName({
            invalid: hasError,
            ...(size === undefined ? {} : { size }),
          })}
          rows={
            size === 'growing'
              ? Math.min(
                  8,
                  Math.max(
                    3,
                    value.split('\n').length,
                    Math.ceil(value.length / 40),
                  ),
                )
              : undefined
          }
          value={value}
          required={required ?? false}
          aria-required={required ?? false}
          spellCheck={false}
          aria-invalid={hasError}
          aria-describedby={described === '' ? undefined : described}
          onChange={(event): void => {
            onChange(event.target.value);
          }}
        />
        {hasHint ? (
          <p className="m-0 text-secondary text-muted" id={hintId}>
            <WrapText>{hint}</WrapText>
          </p>
        ) : null}
        {hasError ? (
          <p
            className="m-0 whitespace-pre-line text-secondary text-danger"
            id={errorId}
            role="alert"
          >
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * A labelled value that a person copies and cannot change.
 *
 * A machine value such as a link is text that a person moves to another
 * program, so the field carries it in a monospaced face, selects the whole
 * value whenever it takes focus, and stays a real input that the keyboard
 * reaches. A read only input keeps the value selectable and copyable, which a
 * paragraph of text does not.
 *
 * The field takes no `onChange`, so nothing can write through it, and it
 * reports `readonly` to assistive technology rather than `disabled`, because
 * a disabled control leaves the tab order and the value with it.
 *
 * `takeFocus` moves the caret here when the field appears. It calls `focus`
 * from an effect rather than passing the `autoFocus` attribute, because that
 * attribute acts while a document loads and this field appears long after
 * that, inside an open dialog, in answer to an action.
 */
export function ReadOnlyField({
  id,
  label,
  value,
  takeFocus,
  describedBy,
  autoComplete,
  plain = false,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  /**
   * The autocomplete token of the value, such as `username`, so a password
   * manager saves the value with a new password of the same form.
   */
  readonly autoComplete?: string | undefined;
  /** Takes focus when the field appears, for a value shown one time. */
  readonly takeFocus?: boolean | undefined;
  readonly describedBy?: string | undefined;
  readonly plain?: boolean;
}): ReactNode {
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (takeFocus !== true) return;
    inputRef.current?.focus();
  }, [takeFocus]);
  return (
    <div className="ui-field-group flex flex-col gap-2">
      <label className={fieldLabelClassName} htmlFor={id}>
        {label}
      </label>
      <div className="flex flex-col gap-1">
        <input
          ref={inputRef}
          id={id}
          className={fieldClassName({
            className: plain ? 'bg-surface text-muted' : 'font-mono',
          })}
          type="text"
          value={value}
          readOnly
          autoComplete={autoComplete}
          aria-describedby={describedBy}
          onFocus={(event): void => {
            event.currentTarget.select();
          }}
        />
      </div>
    </div>
  );
}

/** One option of {@link SelectField}. */
export type SelectOption = {
  readonly value: string;
  readonly label: string;
};

/**
 * A labeled native select.
 *
 * The box and the chevron come from this product, so the select has the
 * height and the shape of the fields beside it in every browser.
 *
 * A `hint` is one sentence under the field that says what the choice does.
 * The select names it as its description, so a screen reader reads it with
 * the field and not after it.
 *
 * `busy` is for the time of a save: a change does nothing, and the select
 * keeps the focus, which a disabled select loses.
 */
export function SelectField({
  id,
  label,
  value,
  options,
  onChange,
  hint,
  busy = false,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly options: readonly SelectOption[];
  readonly onChange: (value: string) => void;
  readonly hint?: string | undefined;
  readonly busy?: boolean;
}): ReactNode {
  const hintId = `${id}-hint`;
  return (
    <div className="ui-field-group flex flex-col gap-2">
      <label className={fieldLabelClassName} htmlFor={id}>
        {label}
      </label>
      <div className="flex flex-col gap-1">
        <div className="relative">
          <select
            aria-disabled={busy}
            id={id}
            className={selectClassName()}
            value={value}
            aria-describedby={
              hint === undefined || hint.trim() === '' ? undefined : hintId
            }
            onChange={(event): void => {
              if (!busy) onChange(event.target.value);
            }}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDownIcon className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-muted" />
        </div>
        {hint === undefined || hint.trim() === '' ? null : (
          <p className="m-0 text-secondary text-muted" id={hintId}>
            <WrapText>{hint}</WrapText>
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * A polite live status region.
 *
 * Sync and save states render here with `role="status"`, so assistive
 * technology announces changes without moving focus.
 */
export function StatusRegion({
  message,
}: {
  readonly message: string;
}): ReactNode {
  return (
    <Inset
      as="p"
      padY={1}
      className="text-secondary text-muted"
      role="status"
      aria-live="polite"
    >
      {message}
    </Inset>
  );
}

/** A field whose value opens a choice instead of text entry. */
export function FieldButton({
  invalid = false,
  className = '',
  ...props
}: ComponentProps<'button'> & { readonly invalid?: boolean }): ReactNode {
  return (
    <button
      {...props}
      data-invalid={invalid || undefined}
      className={`${fieldClassName({ invalid })} flex cursor-pointer items-center gap-2 text-left ${className}`}
    />
  );
}

/** A custom field has the same label and help distances as a text field. */
export function FieldGroup({
  id,
  label,
  children,
  ...props
}: Omit<ComponentProps<'div'>, 'id'> & {
  readonly id: string;
  readonly label: string;
}): ReactNode {
  return (
    <Stack
      {...props}
      gap={2}
      className={`ui-field-group ${props.className ?? ''}`}
    >
      <label id={`${id}-label`} htmlFor={id} className={fieldLabelClassName}>
        {label}
      </label>
      <Stack gap={1}>{children}</Stack>
    </Stack>
  );
}

export function SectionAddAction(
  props: Omit<ComponentProps<typeof Button>, 'variant' | 'size' | 'icon'>,
): ReactNode {
  return (
    <Button {...props} variant="secondary" size="compact" icon={<PlusIcon />} />
  );
}
