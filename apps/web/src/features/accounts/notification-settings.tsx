import { useCallback, useEffect, useState } from 'react';
import {
  deleteNotificationChannel,
  getPushKey,
  listNotificationChannels,
  testNotificationChannel,
  updateNotificationChannel,
  type NotificationChannel,
} from '@notesapp/api-client';
import { BellIcon, Button, ListRow, Notice, Stack, Switch } from '@notesapp/ui';
import { useSession } from '../../app.tsx';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import {
  deviceChannelId,
  forgetPushChannel,
  pushSupported,
  syncPushChannel,
} from '../../pwa/push.ts';
import { setChannelAttention } from '../../pwa/channel-attention.ts';
import { SettingsDialog } from './settings-dialog.tsx';
import { SettingsSection } from './settings-section.tsx';

export function NotificationSettings() {
  const account = useSession().account;
  const accountId = account?.accountId;
  const [channels, setChannels] = useState<NotificationChannel[]>([]),
    [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [problem, setProblem] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const currentId = account && deviceChannelId(account.accountId);
  const load = useCallback(async () => {
    const [list, push] = await Promise.all([
      listNotificationChannels(),
      getPushKey(),
    ]);
    if (!list.data || !push.data)
      throw new Error('The notification channels did not load.');
    if (accountId) setChannelAttention(accountId, list.data.channels);
    setChannels(list.data.channels);
    setKey(push.data.publicKey);
  }, [accountId]);
  useEffect(() => {
    void load().catch(() =>
      setProblem('The notification channels did not load.'),
    );
  }, [load]);
  async function act(f: () => Promise<void>) {
    setMessage('');
    setProblem('');
    setBusy(true);
    try {
      await f();
      await load();
    } catch (error) {
      setProblem(
        error instanceof Error
          ? error.message
          : 'The channel did not change. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function subscribe() {
    if (!account) return;
    await syncPushChannel(account.accountId, true);
    setMessage('Notifications are on for this browser.');
  }
  function row(c: NotificationChannel) {
    const name = c.id === currentId ? 'This browser' : c.name;
    const help =
      c.kind === 'webpush' && 'browser' in c.publicConfig
        ? c.publicConfig.browser + '. Web Push.'
        : c.name;
    return (
      <Stack key={c.id} gap={2}>
        <ListRow
          leading={<BellIcon />}
          label={name}
          help={help}
          onClick={() => setEdit(edit === c.id ? null : c.id)}
          control={
            <Button
              variant="ghost"
              disabled={busy || !c.enabled}
              onClick={(e) => {
                e.stopPropagation();
                void act(async () => {
                  const reply = await testNotificationChannel({
                    body: { channelId: c.id },
                  });
                  if (reply.data?.result !== 'sent')
                    throw new Error(
                      'The test notification did not reach the service.',
                    );
                  setMessage('Test notification sent.');
                });
              }}
            >
              Test
            </Button>
          }
        />
        {edit === c.id && (
          <>
            <Switch
              label="Enable this channel"
              checked={c.enabled}
              disabled={busy}
              onChange={(enabled) =>
                void act(async () => {
                  if (
                    !(
                      await updateNotificationChannel({
                        path: { channelId: c.id },
                        body: { enabled },
                      })
                    ).data
                  )
                    throw new Error('The channel did not change.');
                })
              }
            />
            <Switch
              label="Show the task name"
              checked={c.showTaskName}
              disabled={busy}
              onChange={(showTaskName) =>
                void act(async () => {
                  if (
                    !(
                      await updateNotificationChannel({
                        path: { channelId: c.id },
                        body: { showTaskName },
                      })
                    ).data
                  )
                    throw new Error('The channel did not change.');
                })
              }
            />
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  if (c.id === currentId) await forgetPushChannel();
                  else if (
                    !(
                      await deleteNotificationChannel({
                        path: { channelId: c.id },
                      })
                    ).data
                  )
                    throw new Error('The channel was not removed.');
                  setEdit(null);
                })
              }
            >
              Remove channel
            </Button>
          </>
        )}
      </Stack>
    );
  }
  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'notification-channels')}
      heading="Channels"
    >
      <Button variant="secondary" onClick={() => setAdding(true)}>
        Add channel
      </Button>
      {adding && (
        <SettingsDialog
          open
          title="Add channel"
          titleId="add-channel-title"
          onClose={() => setAdding(false)}
        >
          <Stack gap={2}>
            <ListRow
              leading={<BellIcon />}
              label="This browser (Web Push)"
              help={
                !key
                  ? 'Web Push is off on this installation.'
                  : !pushSupported()
                    ? 'Open the Home Screen app on iPhone, or use a browser with Web Push.'
                    : currentId
                      ? 'This browser already receives reminders.'
                      : 'Receive task reminders on this device.'
              }
              control={
                <Button
                  variant="secondary"
                  disabled={busy || !key || !pushSupported() || !!currentId}
                  onClick={() =>
                    void act(async () => {
                      await subscribe();
                      setAdding(false);
                    })
                  }
                >
                  Subscribe
                </Button>
              }
            />
            {problem && <Notice tone="problem" message={problem} />}
          </Stack>
        </SettingsDialog>
      )}
      {channels.map(row)}
      {channels.some((c) => c.disabledReason) && (
        <Stack gap={2}>
          <h3>Needs attention</h3>
          {channels
            .filter((c) => c.disabledReason)
            .map((c) => (
              <ListRow
                key={c.id}
                label={c.name}
                help={
                  c.kind === 'webpush'
                    ? 'Open the app on that device to turn it on again.'
                    : (c.disabledReason ?? '')
                }
              />
            ))}
        </Stack>
      )}
      {message && <p role="status">{message}</p>}
      {!adding && problem && <Notice tone="problem" message={problem} />}
    </SettingsSection>
  );
}
