import {
  Fragment,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  deleteNotificationChannel,
  getPushKey,
  listNotificationChannels,
  testNotificationChannel,
  updateNotificationChannel,
  type NotificationChannel,
} from '@tidynotebook/api-client';
import {
  BellIcon,
  Button,
  Card,
  IconButton,
  Inline,
  DialogBody,
  MoreIcon,
  ListRow,
  Notice,
  Switch,
  SectionAddAction,
} from '@tidynotebook/ui';
import { useSession } from '../../app/session.ts';
import { changePreferences } from '../../app/shown-account.ts';
import { relativeTime } from '../../lib/relative-time.ts';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import {
  deviceChannelId,
  forgetPushChannel,
  notificationsBlocked,
  pushSupported,
  syncPushChannel,
} from '../../pwa/push.ts';
import {
  channelSession,
  setChannelAttention,
  startChannelRead,
} from '../../pwa/channel-attention.ts';
import { notificationService, notificationServices } from '@tidynotebook/core';
import { ServiceChannelSettings } from './service-channel-settings.tsx';
import { serviceTestSent } from './service-test-sent.ts';
import { SettingsDialog } from './settings-dialog.tsx';
import { LoadProblem } from './load-problem.tsx';
import {
  SettingListLoading,
  SettingMessage,
  SettingsSection,
} from './settings-section.tsx';
import { track } from '../../lib/product-analytics.ts';

const blockedHelp =
  'This browser blocks notifications from this site. Allow them in the site settings of the browser.';

const serviceChoices = notificationServices.toSorted((left, right) =>
  left.name.localeCompare(right.name),
);

/** Sends a test, and gives the message for the person. */
async function testChannel({
  id,
  kind,
}: Pick<NotificationChannel, 'id' | 'kind'>): Promise<string> {
  const reply = await testNotificationChannel({ body: { channelId: id } });
  if (reply.data?.result !== 'sent')
    throw new Error('The test notification did not reach the service.');
  return kind === 'webpush'
    ? 'Test notification sent. If you do not see it, check notification settings in the browser and operating system on that device.'
    : serviceTestSent;
}

export function NotificationSettings() {
  const account = useSession().account;
  const accountId = account?.accountId;
  const [channels, setChannels] = useState<NotificationChannel[] | null>(null),
    [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [problem, setProblem] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [serviceForm, setServiceForm] = useState<{
    kind: string;
    channel?: NotificationChannel;
  } | null>(null);
  const [legacy, setLegacy] = useState(true);
  const service = serviceForm && notificationService(serviceForm.kind);
  const addButton = useRef<HTMLButtonElement>(null);
  const currentId = account && deviceChannelId(account.accountId);
  const canSubscribe = key && pushSupported() && !notificationsBlocked();
  const showName = account?.preferences.tasks?.showTaskName;
  // The browser permission can change in its settings while the tab is away.
  const [, readPermission] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    window.addEventListener('focus', readPermission);
    document.addEventListener('visibilitychange', readPermission);
    return () => {
      window.removeEventListener('focus', readPermission);
      document.removeEventListener('visibilitychange', readPermission);
    };
  }, []);
  const load = useCallback(
    async (from = channelSession()) => {
      const read = startChannelRead();
      const [list, push] = await Promise.all([
        listNotificationChannels({
          headers: { 'x-notesapp-notification-services': '1' },
        }),
        getPushKey(),
      ]);
      if (!list.data || !push.data)
        throw new Error('The notification channels did not load.');
      if (accountId)
        setChannelAttention(accountId, list.data.channels, read, from);
      setChannels(list.data.channels);
      setLegacy(list.data.serviceChannels !== true);
      setKey(push.data.publicKey);
    },
    [accountId],
  );
  const read = useCallback(() => {
    setProblem('');
    void load().catch(() =>
      setProblem('The notification channels did not load.'),
    );
  }, [load]);
  useEffect(read, [read, showName]);
  async function act(f: () => Promise<void>) {
    // The read after the action belongs to the session that started it.
    const from = channelSession();
    setMessage('');
    setProblem('');
    setBusy(true);
    try {
      await f();
      await load(from);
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
    const provider = notificationService(c.kind);
    const name =
      c.id === currentId
        ? 'This browser'
        : provider
          ? provider.name + ': ' + c.name
          : c.name;
    const help =
      c.kind === 'webpush' && 'browser' in c.publicConfig
        ? c.publicConfig['browser'] +
          '. Web Push.' +
          (c.lastSuccess
            ? ' Last reminder ' + relativeTime(c.lastSuccess, Date.now()) + '.'
            : '')
        : provider?.summary?.(c.publicConfig);
    const blockedHere = c.id === currentId && notificationsBlocked();
    const channelHelp = blockedHere
      ? blockedHelp
      : c.disabledReason
        ? c.disabledReason +
          (c.kind === 'webpush'
            ? ' Open the app on that device to subscribe again.'
            : '')
        : help;
    async function change(body: { enabled?: boolean; showTaskName?: boolean }) {
      const updated = await updateNotificationChannel({
        path: { channelId: c.id },
        body,
      });
      if (!updated.data) throw new Error('The channel did not change.');
      track('settings.changed', { setting: 'notifications' });
    }
    return (
      <Fragment key={c.id}>
        <ListRow
          as="div"
          leading={<BellIcon />}
          label={name}
          help={channelHelp}
          stackControlOnPhone
          control={
            <Inline as="span" align="center" gap={2}>
              <Button
                variant="ghost"
                busy={busy}
                disabled={!c.enabled}
                onClick={(e) => {
                  e.stopPropagation();
                  void act(async () => setMessage(await testChannel(c)));
                }}
              >
                Test
              </Button>
              <IconButton
                glyph={<MoreIcon />}
                label={'Settings for ' + name}
                onClick={() => {
                  setProblem('');
                  setEdit(c.id);
                }}
              />
              <Switch
                hideLabel
                label={'Enable ' + name}
                checked={c.enabled}
                disabled={
                  busy ||
                  (c.kind === 'webpush' && !c.enabled && !!c.disabledReason)
                }
                onChange={(enabled) => void act(() => change({ enabled }))}
              />
            </Inline>
          }
        />
        {edit === c.id && (
          <SettingsDialog
            open
            title={name}
            description="Change how this channel delivers reminders."
            titleId="edit-channel-title"
            onClose={() => setEdit(null)}
          >
            <DialogBody>
              {provider && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setEdit(null);
                    setServiceForm({ kind: provider.kind, channel: c });
                  }}
                >
                  Edit {provider.name} channel
                </Button>
              )}
              {problem && <Notice tone="problem" message={problem} />}
              <Switch
                contentEdge
                label="Show the task name"
                checked={c.showTaskName}
                disabled={busy}
                onChange={(showTaskName) =>
                  void act(() => change({ showTaskName }))
                }
              />
              <Button
                variant="ghost"
                busy={busy}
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
                    track('settings.changed', { setting: 'notifications' });
                    setEdit(null);
                  })
                }
              >
                Remove channel
              </Button>
            </DialogBody>
          </SettingsDialog>
        )}
      </Fragment>
    );
  }
  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'notification-channels')}
      heading="Channels"
      action={
        <Inline className="grow" justify="end">
          <SectionAddAction
            buttonRef={addButton}
            onClick={() => setAdding(true)}
          >
            Add channel
          </SectionAddAction>
        </Inline>
      }
    >
      {adding && (
        <SettingsDialog
          open
          title="Add channel"
          description="Choose where to get task reminders."
          titleId="add-channel-title"
          onClose={() => setAdding(false)}
        >
          <DialogBody>
            {problem && <Notice tone="problem" message={problem} />}
            <Card responsive>
              <ListRow
                leading={<BellIcon />}
                label="This browser"
                help={
                  !key
                    ? 'Browser notifications are off on this installation.'
                    : !pushSupported()
                      ? 'Open the Home Screen app on iPhone or use a browser that supports notifications.'
                      : notificationsBlocked()
                        ? blockedHelp
                        : currentId
                          ? 'This browser already receives reminders.'
                          : 'Get task reminders in this browser.'
                }
                control={
                  <Button
                    variant="secondary"
                    busy={busy}
                    disabled={!canSubscribe || !!currentId}
                    doneText={!!currentId && 'Added'}
                    onClick={() =>
                      void act(async () => {
                        await subscribe();
                        setAdding(false);
                      })
                    }
                  >
                    Add this browser
                  </Button>
                }
              />
              {serviceChoices
                .filter((choice) => !legacy || choice.kind === 'ntfy')
                .map((choice) => (
                  <ListRow
                    key={choice.kind}
                    as="button"
                    leading={<BellIcon />}
                    label={choice.name}
                    aria-label={'Add ' + choice.name}
                    trailing={{ kind: 'chevron' }}
                    onClick={() => {
                      setAdding(false);
                      setServiceForm({ kind: choice.kind });
                    }}
                  />
                ))}
            </Card>
          </DialogBody>
        </SettingsDialog>
      )}
      {serviceForm && service && (
        <ServiceChannelSettings
          service={service}
          legacy={legacy && service.kind === 'ntfy'}
          {...(serviceForm.channel ? { channel: serviceForm.channel } : {})}
          defaultShowName={showName ?? true}
          returnFocus={() => addButton.current?.focus()}
          onClose={() =>
            setServiceForm((current) =>
              current === serviceForm ? null : current,
            )
          }
          onSave={(saved) => {
            setChannels((previous) => {
              const current = previous ?? [];
              return current.some((c) => c.id === saved.id)
                ? current.map((c) => (c.id === saved.id ? saved : c))
                : [...current, saved];
            });
            setProblem('');
            void load().catch(() =>
              setProblem(
                'The channel was saved, but the channel list did not reload.',
              ),
            );
          }}
        />
      )}
      <LoadProblem
        message={channels === null && !adding ? problem : ''}
        waits={channels === null && problem === ''}
        onRetry={read}
      />
      {channels === null ? (
        problem === '' ? (
          <SettingListLoading label="Loading channels" />
        ) : null
      ) : channels.length === 0 ? (
        <SettingMessage>No channels yet.</SettingMessage>
      ) : (
        channels.map(row)
      )}
      {message && <SettingMessage status>{message}</SettingMessage>}
      {channels !== null && !adding && !edit && problem && (
        <Notice tone="problem" message={problem} />
      )}
    </SettingsSection>
  );
}

export function NotificationPrivacy() {
  const { account, adoptPreferences } = useSession();
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  async function change(showTaskName: boolean) {
    setBusy(true);
    setProblem('');
    try {
      const result = await changePreferences({ tasks: { showTaskName } });
      if (!result.data) throw new Error();
      adoptPreferences(result.data);
      track('settings.changed', { setting: 'notifications' });
    } catch {
      setProblem('The lock screen setting did not change.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'notification-privacy')}
      heading="On the lock screen"
    >
      <Switch
        label="Show the task name"
        hint="Set this for all channels. You can change one channel in its settings."
        checked={account?.preferences.tasks?.showTaskName ?? true}
        disabled={busy}
        onChange={(v) => void change(v)}
      />
      {problem && <Notice tone="problem" message={problem} />}
    </SettingsSection>
  );
}
