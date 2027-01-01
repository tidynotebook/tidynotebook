import { useId, type ReactNode } from 'react';
import { ListRow } from './layout.tsx';
import { useSettingsRowActions } from './settings-surface.ts';
import { WrapText } from './inline-text.tsx';
import { checkboxClassNames, switchClassNames } from './control-classes.ts';
import { CheckIcon } from './icons.tsx';
import { Button } from './controls.tsx';

/**
 * A checkbox with its label beside it.
 *
 * The box is a native input, so the space key, the label click and the
 * reported state all come from the platform. Its own appearance is removed
 * and drawn again from the theme, because a native box paints the accent of
 * the operating system and nothing in the palette can reach it.
 *
 * The box carries the component edge, `edge`, which is one of the five
 * controls that it is reserved for: a person reads the state of a checkbox from
 * its shape alone, so the edge has to meet the 3 to 1 non text minimum that
 * `theme.test.ts` holds it to.
 */
export function Checkbox({
  id,
  label,
  checked,
  onChange,
  describedBy,
  invalid,
  disabled = false,
}: {
  readonly id: string;
  /** The words of the choice. A link in them opens without a change of the box. */
  readonly label: ReactNode;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly describedBy?: string | undefined;
  /** A caller's submitted validation error applies to this choice. */
  readonly invalid?: boolean | undefined;
  /** The choice cannot change now, for example while the last one is saved. */
  readonly disabled?: boolean | undefined;
}): ReactNode {
  const classes = checkboxClassNames({ disabled, invalid });
  return (
    <label className={classes.label} htmlFor={id}>
      <span className={classes.frame}>
        <input
          id={id}
          type="checkbox"
          className={classes.box}
          checked={checked}
          disabled={disabled}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onChange={(event): void => {
            onChange(event.target.checked);
          }}
        />
        <CheckIcon className={classes.mark} />
      </span>
      <span>{label}</span>
    </label>
  );
}

/**
 * A full row switch states its value and any unavailable reason. A switch that
 * cannot change now keeps the focus, for example while its change is saved.
 */
export function Switch({
  hideLabel = false,
  contentEdge = false,
  label,
  hint,
  checked,
  disabled = false,
  onChange,
}: {
  readonly contentEdge?: boolean;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
  readonly onChange: (checked: boolean) => void;
} & (
  | { readonly hideLabel: true; readonly checked: boolean }
  | {
      readonly hideLabel?: false;
      /** Without a known value, the row keeps its place and shows no switch. */
      readonly checked: boolean | null;
    }
)): ReactNode {
  const hintId = useId(),
    classes = switchClassNames(checked === true);
  const settingsRow = useSettingsRowActions();
  const change = (): void => {
    if (!disabled && checked !== null) onChange(!checked);
  };
  if (hideLabel)
    return (
      <span className="inline-flex shrink-0 items-center justify-center">
        <button
          type="button"
          role="switch"
          aria-label={label}
          aria-checked={checked === true}
          aria-disabled={disabled}
          className={`${classes.compact} ${settingsRow ? 'justify-end' : 'justify-center'}`}
          onClick={change}
        >
          <span className={classes.track}>
            <span className={classes.thumb} />
          </span>
        </button>
      </span>
    );
  return (
    <ListRow
      as="button"
      density="setting"
      contentEdge={contentEdge}
      label={label}
      help={hint ? <WrapText>{hint}</WrapText> : undefined}
      helpId={hintId}
      trailing={{ kind: 'switch', checked }}
      {...(checked === null ? {} : { role: 'switch', 'aria-checked': checked })}
      aria-describedby={hint ? hintId : undefined}
      aria-disabled={disabled || checked === null}
      className="aria-disabled:cursor-not-allowed aria-disabled:hover:bg-transparent"
      onClick={change}
    />
  );
}

/** Two or more `Segment`s of equal width that choose one mode. */
export function SegmentedControl({
  children,
  label,
}: {
  readonly children: ReactNode;
  readonly label: string;
}): ReactNode {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid auto-cols-fr grid-flow-col max-stacked:grid-flow-row gap-1 rounded-lg bg-hover p-1"
    >
      {children}
    </div>
  );
}

/** One choice of a `SegmentedControl`. */
export function Segment({
  pressed,
  disabled,
  onClick,
  children,
}: {
  readonly pressed: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: string;
}): ReactNode {
  return (
    <Button
      variant="ghost"
      size="segment"
      className="w-full aria-pressed:bg-active aria-pressed:text-strong aria-pressed:inset-ring-1 aria-pressed:inset-ring-edge-line aria-pressed:hover:bg-active"
      disabled={disabled}
      ariaPressed={pressed}
      onClick={onClick}
    >
      <span className="truncate">{children}</span>
    </Button>
  );
}

export const SwitchRow = Switch;
