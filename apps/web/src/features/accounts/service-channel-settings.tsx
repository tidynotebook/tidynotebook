import { Fragment, useState, type ReactNode } from 'react';
import {
  createNotificationChannel,
  updateNotificationChannel,
  testNotificationChannel,
  type NotificationChannel,
  type NotificationServiceFields,
} from '@tidynotebook/api-client';
import {
  normalizeNotificationField,
  type NotificationService,
} from '@tidynotebook/core';
import {
  FormProblem,
  Button,
  DialogBody,
  DialogFooter,
  Form,
  Switch,
  PasswordField,
  TextField,
  useValidationFocus,
} from '@tidynotebook/ui';
import { problemCode } from '../../lib/problem-text.ts';
import { PlanProblem } from './hosted-plan-action.tsx';
import { SettingsDialog } from './settings-dialog.tsx';
import { usePhoneSettings } from './use-phone-settings.ts';
import { serviceTestSent } from './service-test-sent.ts';

type Work = 'save' | 'test' | null;

function TestButton({
  full,
  working,
  onPress,
}: {
  readonly full: boolean;
  readonly working: Work;
  readonly onPress: (form: HTMLFormElement | null) => void;
}): ReactNode {
  return (
    <Button
      variant="secondary"
      full={full}
      busy={working === 'save'}
      busyText={working === 'test' && 'Sending a test'}
      onClick={(event) => onPress(event.currentTarget.form)}
    >
      Send a test
    </Button>
  );
}

export function ServiceChannelSettings({
  service,
  channel,
  legacy,
  defaultShowName,
  onClose,
  returnFocus,
  onSave,
}: {
  readonly service: NotificationService;
  readonly channel?: NotificationChannel;
  readonly legacy: boolean;
  readonly defaultShowName: boolean;
  readonly returnFocus: () => void;
  readonly onClose: () => void;
  readonly onSave: (channel: NotificationChannel) => void;
}) {
  const phone = usePhoneSettings();
  const [name, setName] = useState(channel?.name ?? '');
  const [fields, setFields] = useState<NotificationServiceFields>(() =>
    Object.fromEntries(
      service.fields.map((field) => [
        field.key,
        field.secret
          ? ''
          : (channel?.publicConfig[field.key] ??
            (typeof field.initial === 'function'
              ? field.initial()
              : (field.initial ?? ''))),
      ]),
    ),
  );
  const [showTaskName, setShowTaskName] = useState(
    channel?.showTaskName ?? defaultShowName,
  );
  const [working, setWorking] = useState<Work>(null);
  const focusInvalid = useValidationFocus();
  const [planLimit, setPlanLimit] = useState(false);
  const [problem, setProblem] = useState(''),
    [result, setResult] = useState('');
  const [invalid, setInvalid] = useState<{
    field: string;
    message: string;
  } | null>(null);
  const destinationChanged =
    channel !== undefined &&
    service.fields.some(
      (field) =>
        field.destination &&
        (field.secret
          ? !!fields[field.key]
          : normalizeNotificationField(field, fields[field.key]) !==
            channel.publicConfig[field.key]),
    );

  function changeField(key: string, value: string | null) {
    if (invalid?.field === key) setInvalid(null);
    setFields((previous) => ({ ...previous, [key]: value }));
  }

  async function submit(kind: NonNullable<Work>) {
    setProblem('');
    setPlanLimit(false);
    setResult('');
    setInvalid(null);
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 120)
      return setInvalid({
        field: 'name',
        message: 'Enter a channel name of 1 to 120 characters.',
      });
    const values: NotificationServiceFields = {};
    for (const field of service.fields) {
      const input = fields[field.key];
      if (field.secret && (input === '' || input === null)) {
        if (field.optional) {
          if (input === null) values[field.key] = null;
          continue;
        }
        if (channel && (field.destination || !destinationChanged)) continue;
      }
      const value = normalizeNotificationField(field, input);
      if (value === null)
        return setInvalid({ field: field.key, message: field.invalid });
      values[field.key] = value;
    }
    const accessToken = values['accessToken'];
    const publicConfig = {
      server: values['server'] ?? '',
      topic: values['topic'] ?? '',
    };
    const input = {
      kind: service.kind,
      name: trimmed,
      fields: values,
      showTaskName,
    };
    const legacyInput = {
      kind: 'ntfy' as const,
      name: trimmed,
      publicConfig,
      showTaskName,
      ...(typeof accessToken === 'string' ? { accessToken } : {}),
    };
    setWorking(kind);
    try {
      if (kind === 'test') {
        const reply = await testNotificationChannel({
          body: legacy
            ? legacyInput
            : channel
              ? { channelId: channel.id, fields: values }
              : input,
        });
        if (reply.data?.result !== 'sent')
          throw new Error(
            'The test notification did not reach the service. Check the channel settings.',
          );
        setResult(serviceTestSent);
      } else {
        const reply = channel
          ? await updateNotificationChannel({
              path: { channelId: channel.id },
              body: {
                name: trimmed,
                showTaskName,
                ...(legacy
                  ? {
                      publicConfig,
                      ...(accessToken === undefined ? {} : { accessToken }),
                    }
                  : { fields: values }),
                ...(channel.disabledReason ? { enabled: true } : {}),
              },
            })
          : await createNotificationChannel({
              body: legacy ? legacyInput : input,
            });
        if (problemCode(reply.error) === 'reminder_service_off') {
          setPlanLimit(true);
          setProblem(
            'Your plan includes browser reminders. Upgrade to use this reminder service.',
          );
          return;
        }
        if (!reply.data)
          throw new Error(
            'The channel was not saved. Check the settings and try again.',
          );
        onSave(reply.data);
        onClose();
      }
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : 'The channel request failed.',
      );
    } finally {
      setWorking(null);
    }
  }

  const testButton = (
    <TestButton
      full={phone}
      working={working}
      onPress={(form) => {
        void submit('test');
        if (form) focusInvalid(form);
      }}
    />
  );

  return (
    <SettingsDialog
      open
      title={(channel ? 'Edit ' : 'Add ') + service.name + ' channel'}
      description={service.description}
      titleId="service-channel-title"
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <Form
        regions
        data-dialog-escape="local"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void submit('save');
        }}
      >
        <DialogBody>
          <TextField
            id="service-channel-name"
            label="Name"
            value={name}
            error={invalid?.field === 'name' ? invalid.message : ''}
            onChange={(value) => {
              if (invalid?.field === 'name') setInvalid(null);
              setName(value);
            }}
            required
            autoFocus
          />
          {service.fields.map((field) => {
            const value = fields[field.key];
            const Field = field.secret ? PasswordField : TextField;
            const keepSecret =
              field.secret &&
              channel &&
              (field.destination || !destinationChanged);
            return (
              <Fragment key={field.key}>
                <Field
                  id={service.kind + '-' + field.key}
                  label={field.label}
                  value={value ?? ''}
                  onChange={(text) => changeField(field.key, text)}
                  hint={
                    keepSecret
                      ? 'Leave this empty to keep the saved value.'
                      : field.help
                  }
                  error={invalid?.field === field.key ? invalid.message : ''}
                  autoComplete={field.secret ? 'new-password' : undefined}
                  placeholder={field.optional ? 'Optional' : undefined}
                  required={!field.optional && !keepSecret}
                />
                {keepSecret && field.optional && !value && (
                  <Switch
                    contentEdge
                    label={'Remove the saved ' + field.label.toLowerCase()}
                    checked={value === null}
                    onChange={(checked) =>
                      changeField(field.key, checked ? null : '')
                    }
                  />
                )}
              </Fragment>
            );
          })}
          <Switch
            contentEdge
            label="Show the task name"
            checked={showTaskName}
            onChange={setShowTaskName}
            hint={
              'The ' +
              service.name +
              ' server can read the text of the notification.'
            }
          />
          {service.notice && (
            <p className="text-secondary text-muted">{service.notice}</p>
          )}
          {phone && testButton}
        </DialogBody>
        <DialogFooter
          problem={
            <>
              <PlanProblem message={problem} upgrade={planLimit} />
              <FormProblem tone="success" message={result} />
            </>
          }
        >
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {!phone && testButton}
          <Button
            type="submit"
            busy={working === 'test'}
            busyText={working === 'save' && 'Saving'}
          >
            {channel ? 'Save changes' : 'Add channel'}
          </Button>
        </DialogFooter>
      </Form>
    </SettingsDialog>
  );
}
