import { useState } from 'react';
import {
  createNotificationChannel,
  updateNotificationChannel,
  testNotificationChannel,
  type NotificationChannel,
} from '@notesapp/api-client';
import {
  Button,
  DialogBody,
  DialogFooter,
  Form,
  Switch,
  TextField,
  Notice,
  useValidationFocus,
} from '@notesapp/ui';
import { SettingsDialog } from './settings-dialog.tsx';

export const ntfyTestSent =
  'Test notification sent. If you do not see it, check notification settings in your browser or ntfy app and in your operating system.';

function newTopic() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return 'tidy-' + Array.from(bytes, (byte) => alphabet[byte & 31]).join('');
}

export function NtfySettings({
  channel,
  defaultShowName,
  onClose,
  returnFocus,
  onSave,
}: {
  readonly channel?: NotificationChannel;
  readonly defaultShowName: boolean;
  readonly returnFocus: () => void;
  readonly onClose: () => void;
  readonly onSave: (channel: NotificationChannel) => void;
}) {
  const initial =
    channel && 'topic' in channel.publicConfig
      ? channel.publicConfig
      : undefined;
  const [name, setName] = useState(channel?.name ?? '');
  const [server, setServer] = useState(initial?.server ?? 'https://ntfy.sh');
  const [topic, setTopic] = useState(() => initial?.topic ?? newTopic());
  const [token, setToken] = useState('');
  const [clearToken, setClearToken] = useState(false);
  const [showTaskName, setShowTaskName] = useState(
    channel?.showTaskName ?? defaultShowName,
  );
  const [busy, setBusy] = useState(false);
  const focusInvalid = useValidationFocus();
  const [problem, setProblem] = useState(''),
    [result, setResult] = useState('');
  const [invalid, setInvalid] = useState<{
    field: 'name' | 'server' | 'topic';
    message: string;
  } | null>(null);
  async function submit(test: boolean) {
    setProblem('');
    setResult('');
    setInvalid(null);
    const url = URL.parse(server.trim());
    if (!name.trim() || name.trim().length > 120)
      return setInvalid({
        field: 'name',
        message: 'Enter a channel name of 1 to 120 characters.',
      });
    if (
      !url ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.href !== url.origin + '/'
    )
      return setInvalid({
        field: 'server',
        message: 'Enter the root HTTPS address of the ntfy server.',
      });
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(topic.trim()))
      return setInvalid({
        field: 'topic',
        message:
          'Use 1 to 64 letters, numbers, underscores or hyphens for the topic.',
      });
    const input = {
      kind: 'ntfy' as const,
      name: name.trim(),
      publicConfig: { server: url.origin, topic: topic.trim() },
      showTaskName,
      ...(token ? { accessToken: token } : {}),
    };
    setBusy(true);
    try {
      if (test) {
        const reply = await testNotificationChannel({ body: input });
        if (reply.data?.result !== 'sent')
          throw new Error(
            'The test notification did not reach the service. Check the server, topic and token.',
          );
        setResult(ntfyTestSent);
      } else {
        const reply = channel
          ? await updateNotificationChannel({
              path: { channelId: channel.id },
              body: {
                name: input.name,
                publicConfig: input.publicConfig,
                showTaskName,
                ...(token
                  ? { accessToken: token }
                  : clearToken
                    ? { accessToken: null }
                    : {}),
                ...(channel.disabledReason ? { enabled: true } : {}),
              },
            })
          : await createNotificationChannel({ body: input });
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
      setBusy(false);
    }
  }
  return (
    <SettingsDialog
      open
      title={channel ? 'Edit ntfy channel' : 'Add ntfy channel'}
      description="Choose where ntfy delivers task reminders."
      titleId="ntfy-channel-title"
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
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        <DialogBody>
          <TextField
            id="ntfy-name"
            label="Name"
            value={name}
            error={invalid?.field === 'name' ? invalid.message : undefined}
            onChange={(value) => {
              if (invalid?.field === 'name') setInvalid(null);
              setName(value);
            }}
            required
            autoFocus
          />
          <TextField
            id="ntfy-server"
            label="Server"
            value={server}
            error={invalid?.field === 'server' ? invalid.message : undefined}
            onChange={(value) => {
              if (invalid?.field === 'server') setInvalid(null);
              setServer(value);
            }}
            required
            hint="A server on your home network needs the operator setting for private hosts."
          />
          <TextField
            id="ntfy-topic"
            label="Topic"
            value={topic}
            error={invalid?.field === 'topic' ? invalid.message : undefined}
            onChange={(value) => {
              if (invalid?.field === 'topic') setInvalid(null);
              setTopic(value);
            }}
            required
            hint="Anyone who knows a public topic can read it. Use a long random name or protect the topic on the server."
          />
          <TextField
            id="ntfy-token"
            label="Access token"
            value={token}
            onChange={setToken}
            inputType="password"
            autoComplete="new-password"
            placeholder="Optional"
            hint={
              channel
                ? 'Leave this empty to keep the saved token on the same server.'
                : undefined
            }
          />
          {channel && !token && (
            <Switch
              label="Remove the saved token"
              checked={clearToken}
              onChange={setClearToken}
            />
          )}
          <Switch
            label="Show the task name"
            checked={showTaskName}
            onChange={setShowTaskName}
            hint="The ntfy server can read the text of the notification."
          />
          {problem && <Notice tone="problem" message={problem} />}
          {result && <p role="status">{result}</p>}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {!channel && (
            <Button
              variant="secondary"
              type="button"
              disabled={busy}
              onClick={(event) => {
                void submit(true);
                if (event.currentTarget.form)
                  focusInvalid(event.currentTarget.form);
              }}
            >
              Send a test
            </Button>
          )}
          <Button type="submit" disabled={busy}>
            {channel ? 'Save changes' : 'Add channel'}
          </Button>
        </DialogFooter>
      </Form>
    </SettingsDialog>
  );
}
