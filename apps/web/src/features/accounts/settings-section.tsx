import {
  Card,
  Button,
  Stack,
  ListRow,
  SectionHeading,
  WrapText,
  Switch,
  type PageSection,
} from '@tidynotebook/ui';
/**
 * One section of Settings and of the pages that belong to it.
 *
 * Desktop sections use flat rows and divider headings. Phone Settings puts
 * each group in one card. The shared spacing roles define both layouts.
 *
 * The title and the heading come from the list of sections of the page,
 * which the side region reads as well, so the two cannot disagree. Settings and
 * Accounts both take this one layout, because Accounts is a part of Settings.
 */
import { Children, useContext, type ReactNode, type Ref } from 'react';
import { usePhoneSettings } from './use-phone-settings.ts';
import { SettingsTopicContext } from './settings-topic-context.ts';

/** A whole action row on phone, with the existing flat action on desktop. */
export function SettingActionRow({
  label,
  desktopLabel,
  help,
  actionLabel,
  onClick,
  disabled,
  busy = false,
  busyText,
  danger = false,
  icon,
}: {
  readonly label: string;
  readonly desktopLabel?: string;
  readonly help?: string | undefined;
  readonly actionLabel: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  /** Another action of the page runs. The row waits and keeps the focus. */
  readonly busy?: boolean;
  /** Names the work that runs. The row ignores a press but keeps the focus. */
  readonly busyText?: string | false;
  readonly danger?: boolean;
  readonly icon?: ReactNode;
}): ReactNode {
  const phone = usePhoneSettings();
  if (!phone)
    return (
      <SettingRow label={desktopLabel ?? label.replace(/…$/, '')} help={help}>
        <Button
          variant="secondary"
          size="compact"
          tone={danger ? 'danger' : undefined}
          icon={icon}
          disabled={disabled}
          busy={busy}
          busyText={busyText}
          onClick={onClick}
        >
          {actionLabel}
        </Button>
      </SettingRow>
    );
  return (
    <ListRow
      as="button"
      density="setting"
      leading={icon}
      label={label}
      labelTone={danger ? 'danger' : 'accent'}
      help={help?.trim() ? <WrapText>{help}</WrapText> : undefined}
      {...(busy || busyText
        ? {
            'aria-disabled': true,
            'aria-label': busyText || `${label}, busy`,
            onClick: () => {},
          }
        : { disabled, onClick })}
      className="ui-settings-action-link text-left"
    />
  );
}

/** One section: its name and sentence, then its controls. */
export function SettingsSection({
  section,
  grouped = false,
  heading,
  action,
  danger = false,
  description,
  warning,
  isHeld = false,
  children,
}: {
  readonly section: PageSection;
  /** Keeps its place but does not show, while a list above it can grow. */
  readonly isHeld?: boolean;
  readonly grouped?: boolean;
  /** The group label in the modal, when it is not the section title. */
  readonly heading?: string | undefined;
  readonly action?: ReactNode;
  /** Draws the group label in the danger colour, for the Danger zone. */
  readonly danger?: boolean | undefined;
  readonly description?: string | undefined;
  readonly warning?: string | undefined;
  readonly rows?: boolean;
  readonly children: ReactNode;
}): ReactNode {
  const topic = useContext(SettingsTopicContext);
  if (Children.toArray(children).length === 0) return null;
  const hidden = topic !== null && topic.hiddenTitles.includes(section.id);
  return (
    <Stack
      as="section"
      gap={2}
      aria-label={section.title}
      className={isHeld ? 'invisible' : undefined}
    >
      {hidden ? (
        action
      ) : topic !== null ? (
        <SectionHeading
          id={section.id}
          label={heading ?? section.title}
          action={action}
          danger={danger}
          divider
        />
      ) : (
        <Stack gap={1}>
          <h2
            id={section.id}
            tabIndex={-1}
            className="text-title-header text-strong"
          >
            {section.title}
          </h2>
          {action}
          {description === undefined ? null : (
            <p className="text-secondary text-muted">{description}</p>
          )}
        </Stack>
      )}
      {topic?.helpSection === section.id && description !== undefined ? (
        <p className="text-secondary text-muted">{description}</p>
      ) : null}
      {grouped ? (
        <Stack gap={{ fine: 6, coarse: 4 }} className="min-w-0">
          {warning === undefined ? null : (
            <p className="text-secondary text-muted">{warning}</p>
          )}
          {children}
        </Stack>
      ) : (
        <Card responsive className="min-w-0">
          {warning === undefined ? null : (
            <p className="text-secondary text-muted">{warning}</p>
          )}
          {children}
        </Card>
      )}
    </Stack>
  );
}

export function SettingMessage({
  as,
  status = false,
  children,
}: {
  readonly as?: 'li';
  readonly status?: boolean;
  readonly children: string;
}): ReactNode {
  return (
    <ListRow as={as ?? 'div'} density="setting">
      <p
        role={status ? 'status' : undefined}
        className="text-secondary text-muted"
      >
        {children}
      </p>
    </ListRow>
  );
}

/** Reads a list again after a failure. */
export function SettingRetryRow({
  onRetry,
}: {
  readonly onRetry: () => void;
}): ReactNode {
  return (
    <SettingRow label={null}>
      <Button variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </SettingRow>
  );
}

/** The place of a list that loads: one row, as the message of an empty list. */
export function SettingListLoading({
  label,
}: {
  readonly label: string;
}): ReactNode {
  return (
    <ListRow as="div" density="setting">
      <div role="status" aria-busy="true" className="w-full text-secondary">
        <span className="sr-only">{label}</span>
        <span
          aria-hidden="true"
          className="block h-lh w-1/2 rounded-md bg-hover motion-safe:animate-pulse"
        />
      </div>
    </ListRow>
  );
}

/**
 * One compact row of the Settings modal (issue 517, item 8): the label and
 * help on the left and the control on the right. Phone help can use two lines.
 */
export function SettingRow({
  label,
  help,
  children,
  value,
  stackValueOnPhone = false,
}: {
  readonly label: ReactNode;
  readonly help?: string | undefined;
  readonly children?: ReactNode;
  readonly value?: ReactNode;
  readonly stackValueOnPhone?: boolean;
}): ReactNode {
  return (
    <ListRow
      as="div"
      density="setting"
      label={label}
      help={help?.trim() ? <WrapText>{help}</WrapText> : undefined}
      control={children}
      value={value}
      stackControlOnPhone={stackValueOnPhone}
    />
  );
}

/** Tells a viewer why the settings of new notes show values only. */
export function ViewerSettingsMessage(): ReactNode {
  return <SettingMessage>Viewers cannot change these settings.</SettingMessage>;
}

/**
 * A whole Settings row opens one draft view. With no `onClick`, the row shows
 * the value to a person who cannot change it.
 */
export function SettingChoiceRow({
  label,
  help,
  value,
  valueIcon,
  onClick,
  disabled = false,
  buttonRef,
  stackValueOnPhone,
}: {
  readonly label: string;
  readonly help: string;
  readonly value: string;
  readonly valueIcon?: ReactNode;
  readonly onClick: (() => void) | undefined;
  readonly disabled?: boolean;
  readonly buttonRef?: Ref<HTMLButtonElement>;
  readonly stackValueOnPhone?: boolean;
}): ReactNode {
  return (
    <ListRow
      density="setting"
      label={label}
      help={help.trim() ? <WrapText>{help}</WrapText> : undefined}
      value={value}
      valueIcon={valueIcon}
      stackControlOnPhone={stackValueOnPhone ?? false}
      {...(onClick === undefined
        ? { as: 'div' }
        : {
            as: 'button',
            buttonRef,
            trailing: { kind: 'chevron' },
            // It keeps the focus of the person while a choice is saved.
            'aria-disabled': disabled,
            onClick: disabled ? () => {} : onClick,
            className:
              'ui-settings-choice text-left aria-disabled:cursor-not-allowed aria-disabled:hover:bg-transparent',
          })}
    />
  );
}

/** A Settings switch shares the same row, help line, and divider as actions. */
export function SettingSwitchRow({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  readonly label: string;
  readonly help: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (checked: boolean) => void;
}): ReactNode {
  return (
    <Switch
      label={label}
      hint={help}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
    />
  );
}
