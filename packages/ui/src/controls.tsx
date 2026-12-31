import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type ComponentProps,
  type MouseEventHandler,
} from 'react';
import { flushSync } from 'react-dom';
import { FormSubmittedContext } from './form-context.ts';
import { Stack, Inline, Inset, FieldValue } from './primitives.tsx';
import { ListRow } from './layout.tsx';
import { Pill } from './section-heading.tsx';
import { useSettingsRowActions } from './settings-surface.ts';
import { FieldNote } from './field-note.tsx';
/**
 * Accessible application controls.
 *
 * Every control is a thin wrapper over a native element, so keyboard use,
 * focus, labels, and touch target size come from the platform. Every class it
 * renders comes from `./control-classes.ts`, which is the one recipe of a
 * control. No control here writes a class of its own except the distances
 * inside itself.
 */
import { holdScroll } from './hold-scroll.ts';
import { inputSettings, isTouchInput } from './input-focus.ts';

import {
  buttonClassName,
  buttonIconClassName,
  compactButtonVisualClassName,
  fieldClassName,
  labelInSentence,
  requiredFieldMessage,
  type ButtonSize,
  type IconSize,
  type ButtonTone,
  type ButtonVariant,
  fieldGroupClassName,
  fieldLabelClassName,
} from './control-classes.ts';
import { DisclosureIcon, SearchIcon } from './icons.tsx';
import { EyeIcon, EyeOffIcon } from './page-icons.tsx';

type ButtonProps = Omit<
  ComponentProps<'button'>,
  | 'onClick'
  | 'children'
  | 'className'
  | 'title'
  | 'type'
  | 'disabled'
  | 'tabIndex'
> & {
  readonly iconSize?: IconSize | undefined;
  readonly type?: 'button' | 'submit' | undefined;
  readonly variant?: ButtonVariant | undefined;
  readonly size?: ButtonSize | undefined;
  readonly tone?: ButtonTone | undefined;
  readonly disabled?: boolean | undefined;
  readonly onClick?: MouseEventHandler<HTMLButtonElement> | undefined;
  readonly children?: ReactNode | undefined;
  readonly label?: string | undefined;
  /**
   * The page works, so the button is off for a moment. It looks disabled and
   * does nothing, but it keeps the focus, and assistive software reads that it
   * is busy. Use `busyText` in its place on the one button that did the press.
   * A button whose children are not plain words needs a `label` for this.
   */
  readonly busy?: boolean | undefined;
  /**
   * What the button does now, such as Saving. The words on the button and its
   * width do not change, because a button that grows moves its neighbours. The
   * button does nothing then, and assistive software reads this name. It keeps
   * the focus, so a person who used the keyboard goes on from the same button.
   */
  readonly busyText?: string | false | undefined;
  /**
   * What the button did, such as Copied. It stands in the place of the words
   * and does not change the width, so it is about as long as they are.
   */
  readonly doneText?: string | false | undefined;
  readonly icon?: ReactNode | undefined;
  readonly className?: string | undefined;
  readonly tooltip?: string | undefined;
  readonly buttonRef?: Ref<HTMLButtonElement> | undefined;
  readonly ariaControls?: string | undefined;
  readonly ariaExpanded?: boolean | undefined;
  readonly ariaHasPopup?: 'dialog' | 'menu' | undefined;
  readonly ariaPressed?: boolean | undefined;
  /**
   * The place of the button in the tab order. A group with one tab stop,
   * such as a toolbar, passes -1 to every button but the one in reach.
   */
  readonly tabIndex?: number | undefined;
  /** Keeps the touch target and draws a smaller surface inside it. */
  readonly full?: boolean;
  readonly compact?: boolean | undefined;
  readonly optical?: boolean;
  readonly hideTextOnPhone?: boolean;
  readonly truncateLabel?: boolean;
  readonly textEdge?: 'start' | 'end' | undefined;
};

/** A disabled button would drop the focus, so this one only ignores a press. */
const busyProps = {
  'aria-disabled': true,
  'data-busy': '',
  onClick: (event: { preventDefault: () => void }) => {
    // This also stops the submit that the Enter key starts in a field.
    event.preventDefault();
  },
};

/** What a press does, and the name that says why it does nothing. */
const workProps = ({
  busy,
  busyText,
  label,
  disabled,
  onClick,
  children,
}: ButtonProps) => {
  if (!busy && !busyText) return { disabled, onClick, 'aria-label': label };
  const name = label ?? (typeof children === 'string' ? children : '');
  return {
    ...busyProps,
    'aria-label': busyText || (name && `${name}, busy`) || undefined,
  };
};

function ButtonContent({
  size,
  icon,
  iconSize,
  doneText,
  hideTextOnPhone,
  truncateLabel,
  children,
}: ButtonProps): ReactNode {
  if (size === 'field') return <FieldValue icon={icon}>{children}</FieldValue>;
  const labelClassName =
    [
      hideTextOnPhone && 'max-md:hidden',
      doneText && 'relative',
      (truncateLabel || size === 'property') && 'truncate',
    ]
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <>
      {icon !== undefined ? (
        <span
          className={buttonIconClassName(size, iconSize)}
          aria-hidden="true"
        >
          {icon}
        </span>
      ) : null}
      {children !== undefined && children !== null ? (
        <span className={labelClassName}>
          {doneText ? (
            <>
              <span className="invisible">{children}</span>
              <span
                className={`absolute inset-0 flex ${icon === undefined ? 'justify-center' : ''}`}
              >
                {doneText}
              </span>
            </>
          ) : (
            children
          )}
        </span>
      ) : null}
    </>
  );
}

/**
 * A labeled push button.
 *
 * A button with no children is an icon only button, so it takes the square
 * shape of its size here rather than at every call site. It needs a `label`,
 * which names it for assistive software.
 */
export function Button({
  type,
  variant = 'primary',
  size = 'default',
  tone,
  disabled,
  onClick,
  children,
  label,
  busy,
  busyText,
  doneText,
  icon,
  className: extraClassName,
  tooltip,
  buttonRef,
  ariaControls,
  ariaExpanded,
  ariaHasPopup,
  ariaPressed,
  tabIndex,
  full = false,
  compact = false,
  optical = false,
  hideTextOnPhone = false,
  truncateLabel = false,
  textEdge,
  iconSize,
  ref: nativeRef,
  ...nativeProps
}: ButtonProps): ReactNode {
  const settingsRow = useSettingsRowActions();
  const hasChildren = children !== undefined && children !== null;
  const classes = buttonClassName({
    variant,
    settingsRow,
    size: settingsRow ? 'compact' : size,
    tone,
    iconOnly: !hasChildren,
    iconSize,
    compact,
    textEdge,
    className: extraClassName,
  });

  const content = (
    <ButtonContent
      size={size}
      icon={icon}
      iconSize={iconSize}
      doneText={doneText}
      hideTextOnPhone={hideTextOnPhone}
      truncateLabel={truncateLabel}
    >
      {children}
    </ButtonContent>
  );

  const button = (
    <button
      {...nativeProps}
      ref={buttonRef ?? nativeRef}
      data-button-role={
        size === 'field' || size === 'property' || size === 'segment'
          ? size
          : undefined
      }
      type={type ?? 'button'}
      className={`${full ? 'w-full' : ''} ${truncateLabel ? 'max-w-full' : ''} ${classes} ${optical ? 'absolute inset-x-1 top-0 coarse:inset-x-0' : ''} ${settingsRow ? 'ds-row-button coarse:border-0 coarse:bg-transparent!' : ''} ${settingsRow && variant === 'secondary' && tone !== 'danger' ? 'coarse:text-accent' : ''}`}
      {...workProps({ busy, busyText, label, disabled, onClick, children })}
      aria-controls={ariaControls}
      aria-expanded={ariaExpanded}
      aria-haspopup={ariaHasPopup}
      aria-pressed={ariaPressed}
      tabIndex={tabIndex}
      data-tooltip={tooltip}
    >
      {compact ? (
        <span
          className={compactButtonVisualClassName({
            variant,
            size,
            tone,
            iconOnly: !hasChildren,
            iconSize,
          })}
        >
          {content}
        </span>
      ) : (
        content
      )}
    </button>
  );
  if (optical)
    return (
      <span
        className={`relative inline-flex h-7 shrink-0 coarse:h-touch-target ${hideTextOnPhone ? 'coarse:max-md:w-11' : ''}`}
      >
        <span
          aria-hidden="true"
          className="invisible inline-flex items-center gap-2 px-3 text-label narrow-coarse:px-4"
        >
          {content}
        </span>
        {button}
      </span>
    );
  return button;
}

/**
 * One fact about the row it sits on, as a small pill.
 *
 * A badge states a fact and never an action, so it is not a control and it
 * carries no tone. The word is the meaning.
 */
export function Badge({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return <Pill>{children}</Pill>;
}

/** A password input with an eye at its end. */
function PasswordInput({
  label,
  ...props
}: ComponentProps<'input'> & { readonly label: string }): ReactNode {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const show = (next: boolean): void => {
    const restore = box.current ? holdScroll(box.current) : undefined;
    flushSync(() => setShown(next));
    restore?.();
  };
  // A password manager offers to save a password field only, and a shown
  // password does not stay on the screen after a failure.
  useEffect(() => {
    if (!shown) return;
    const form = box.current?.closest('form');
    const hide = () => show(false);
    form?.addEventListener('submit', hide);
    return () => form?.removeEventListener('submit', hide);
  }, [shown]);
  // "Show the password again" would sound like one more time.
  const name = labelInSentence(label).replace(/^(.*) again$/, 'second $1');
  const action = `${shown ? 'Hide' : 'Show'} the ${name}`;
  return (
    <div ref={box} className="relative">
      <input
        {...props}
        {...inputSettings(shown ? 'shown-password' : 'password')}
      />
      <Button
        variant="ghost"
        icon={shown ? <EyeOffIcon /> : <EyeIcon />}
        iconSize="toolbar"
        label={action}
        tooltip={action}
        className="absolute end-1.5 top-1/2 -translate-y-1/2 coarse:end-0"
        onMouseDown={(event) => {
          // The input keeps the focus, so the keyboard of a phone stays open.
          event.preventDefault();
        }}
        onClick={() => show(!shown)}
      />
    </div>
  );
}

/** The room for what stands inside the box of a field. */
const sideRoomClasses: Readonly<Record<string, string>> = {
  search: 'ps-8',
  password: 'pe-10 coarse:pe-12',
};

/**
 * A labeled text input with an optional rule and an optional field error.
 *
 * `hint` states the rule of the field before anything is submitted, so a
 * person never learns a requirement from a failure. Both the hint and the
 * error are named by `aria-describedby`, so a screen reader reads them with
 * the field.
 *
 * The field carries no length rule of its own. A browser that enforces one
 * answers with its own bubble in its own words, which would compete with
 * the hint and the error of the screen. The screen checks the length and
 * reports it here.
 *
 * A password has an eye at its end, which shows and hides the value. The eye
 * is there from the start, also in an empty field, so nothing moves.
 */
export function TextField({
  listSearch = false,
  describedBy,
  inputRef,
  onKeyDown,
  id,
  label,
  value,
  onChange,
  error: suppliedError,
  longestError,
  hint,
  inputType,
  autoComplete,
  placeholder,
  required,
  autoFocus,
  hideLabel = false,
}: {
  readonly describedBy?: string | undefined;
  readonly inputRef?: React.Ref<HTMLInputElement> | undefined;
  readonly onKeyDown?: React.KeyboardEventHandler<HTMLInputElement> | undefined;
  readonly listSearch?: boolean | undefined;
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** An empty text says that the field can show an error, so it holds a line. */
  readonly error?: string | undefined;
  /** Holds the lines of this error in place of one of the usual length. */
  readonly longestError?: string | undefined;
  /** The rule of the field, stated under it at all times. */
  readonly hint?: string | undefined;
  readonly inputType?:
    'text' | 'exact' | 'email' | 'password' | 'number' | 'search' | undefined;
  readonly autoComplete?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly required?: boolean | undefined;
  readonly autoFocus?: boolean | undefined;
  /** Keeps a visible placeholder with an accessible label. */
  readonly hideLabel?: boolean | undefined;
}): ReactNode {
  const submitted = useContext(FormSubmittedContext);
  const error =
    suppliedError ||
    (submitted && required && value.trim() === ''
      ? requiredFieldMessage(label)
      : '');
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const hasError = error !== undefined && error !== '';
  const hasHint = hint !== undefined && hint !== '';
  const described = [
    describedBy ?? '',
    hasHint ? hintId : '',
    hasError ? errorId : '',
  ]
    .filter(Boolean)
    .join(' ');
  const input: ComponentProps<'input'> = {
    ref: inputRef,
    onKeyDown,
    id,
    className: fieldClassName({
      invalid: hasError,
      className: sideRoomClasses[inputType ?? 'text'],
    }),
    value,
    autoComplete,
    ...inputSettings(inputType),
    placeholder,
    required: required ?? false,
    'aria-required': required ?? false,
    autoFocus: (autoFocus ?? false) && (!listSearch || !isTouchInput()),
    'aria-invalid': hasError,
    'aria-describedby': described === '' ? undefined : described,
    onChange: (event): void => {
      onChange(event.target.value);
    },
  };
  const listSearchMark = listSearch ? '' : undefined;
  return (
    <div className={fieldGroupClassName}>
      <label
        className={hideLabel ? 'sr-only' : fieldLabelClassName}
        htmlFor={id}
      >
        {label}
      </label>
      <div className="flex flex-col gap-1">
        {inputType === 'search' ? (
          <div className="relative">
            <span
              className="pointer-events-none absolute inset-y-0 start-2 inline-flex items-center text-muted"
              aria-hidden="true"
            >
              <SearchIcon />
            </span>
            <input {...input} data-list-search={listSearchMark} />
          </div>
        ) : inputType === 'password' ? (
          <PasswordInput {...input} label={label} />
        ) : (
          <input {...input} data-list-search={listSearchMark} />
        )}
        <FieldNote
          id={id}
          hint={hint}
          error={error}
          canFail={suppliedError !== undefined || required === true}
          longestError={longestError}
        />
      </div>
    </div>
  );
}

export function DisclosureRow({
  children,
  glyph,
  ...props
}: React.ComponentProps<typeof ListRow> & {
  readonly glyph?: ReactNode;
}): ReactNode {
  return (
    <ListRow {...props} density="tree">
      <span
        className="inline-flex h-5 w-4 shrink-0 items-center"
        aria-hidden="true"
      >
        {glyph}
      </span>
      {children}
    </ListRow>
  );
}

/**
 * The toggle owns `aria-expanded` and the panel is a named region.
 */
export function CollapsibleSection({
  id,
  title,
  open,
  onToggle,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly open: boolean;
  readonly onToggle: (open: boolean) => void;
  readonly children: ReactNode;
}): ReactNode {
  const panelId = `${id}-panel`;
  return (
    <Stack as="section" gap={2} aria-labelledby={id}>
      <DisclosureRow
        as="button"
        id={id}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onToggle(!open)}
        glyph={<DisclosureIcon open={open} />}
      >
        <span data-disclosure-label="" className="flex-1 text-left text-muted">
          {title}
        </span>
      </DisclosureRow>
      {open ? (
        // The `section` above is already the named region of this group, so
        // the panel carries the identifier that `aria-controls` names and no
        // role of its own. It used to carry both, which put two regions with
        // one name in the list a person moves through. The content keeps the
        // header's disclosure slot. Child rows add only deeper indent levels.
        <Inset id={panelId} padX={{ fine: 2, coarse: 3 }} padY={2}>
          <Inline gap={2} align="start">
            <span className="w-4 shrink-0" aria-hidden="true" />
            <div data-disclosure-content={id} className="min-w-0 flex-1">
              {children}
            </div>
          </Inline>
        </Inset>
      ) : null}
    </Stack>
  );
}
export const Field = TextField;
