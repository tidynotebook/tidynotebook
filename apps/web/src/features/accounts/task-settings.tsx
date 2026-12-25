import { useState } from 'react';
import { type TaskPreferencesChange } from '@tidynotebook/api-client';
import {
  DialogBody,
  Notice,
  SelectField,
  Stack,
  Switch,
} from '@tidynotebook/ui';
import { useSession } from '../../app/session.ts';
import { changePreferences } from '../../app/shown-account.ts';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { SettingChoiceRow, SettingsSection } from './settings-section.tsx';
import { SettingsDialog } from './settings-dialog.tsx';
import { useReminderReach } from '../../pwa/channel-attention.ts';
import { SetupHint } from '../setup-hints/setup-hint.tsx';
import { reminderChannelsGuide } from '../setup-hints/reminder-channels-guide.ts';
import { track } from '../../lib/product-analytics.ts';

const reminders = [
  { value: 'off', label: 'Off', minutes: null },
  { value: '0', label: 'At the deadline', minutes: 0 },
  { value: '10', label: '10 minutes before', minutes: 10 },
  { value: '30', label: '30 minutes before', minutes: 30 },
  { value: '60', label: '1 hour before', minutes: 60 },
] as const;
export function TaskSettings() {
  const session = useSession(),
    prefs = session.account?.preferences.tasks;
  const reachable = useReminderReach(session.account?.accountId ?? null);
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const selectedReminder =
    reminders.find(
      (option) =>
        option.minutes === (prefs ? prefs.automaticReminderMinutes : 0),
    ) ?? reminders[1];
  async function write(tasks: TaskPreferencesChange) {
    setBusy(true);
    setProblem('');
    try {
      const result = await changePreferences({ tasks });
      if (!result.data) throw new Error();
      session.adoptPreferences(result.data);
      track('settings.changed', { setting: 'other' });
      setEdit(false);
    } catch {
      setProblem('The task settings did not change. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack gap={4}>
      <SettingsSection
        section={sectionOf(settingsSections, 'task-lists')}
        heading="Lists"
      >
        <Switch
          label="Show tasks from all workspaces"
          hint="Today, Upcoming and Assigned also show your other workspaces."
          checked={prefs?.allWorkspaces ?? false}
          disabled={busy}
          onChange={(v) => void write({ allWorkspaces: v })}
        />
      </SettingsSection>
      <SettingsSection
        section={sectionOf(settingsSections, 'task-reminders')}
        heading="Reminders"
      >
        <SettingChoiceRow
          label="Automatic reminder"
          help="For tasks with a deadline time."
          value={selectedReminder.label}
          disabled={busy}
          onClick={() => setEdit(true)}
        />
        {reachable === false && selectedReminder.minutes !== null && (
          <SetupHint
            id="automatic-reminder"
            message="Automatic reminders need a notification channel that is on."
            settings={{ page: 'notifications', label: 'Add a channel' }}
            docs={reminderChannelsGuide}
          />
        )}
      </SettingsSection>
      {edit && (
        <SettingsDialog
          open
          title="Automatic reminder"
          description="Choose when to get a reminder."
          titleId="task-choice-title"
          onClose={() => setEdit(false)}
        >
          <DialogBody>
            <fieldset disabled={busy}>
              <SelectField
                id="automatic-reminder"
                label="Remind me"
                value={selectedReminder.value}
                options={reminders}
                onChange={(v) => {
                  const option = reminders.find((r) => r.value === v);
                  if (option)
                    void write({ automaticReminderMinutes: option.minutes });
                }}
              />
            </fieldset>
            {problem && <Notice tone="problem" message={problem} />}
          </DialogBody>
        </SettingsDialog>
      )}
      {!edit && problem && <Notice tone="problem" message={problem} />}
    </Stack>
  );
}
