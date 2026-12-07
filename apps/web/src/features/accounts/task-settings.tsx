import { useState } from 'react';
import {
  updatePreferences,
  type TaskPreferencesChange,
} from '@notesapp/api-client';
import { DialogBody, Notice, SelectField, Stack, Switch } from '@notesapp/ui';
import { useSession } from '../../app.tsx';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { SettingChoiceRow, SettingsSection } from './settings-section.tsx';
import { SettingsDialog } from './settings-dialog.tsx';
import { useReminderReach } from '../../pwa/channel-attention.ts';
import {
  SetupHint,
  reminderChannelsGuide,
} from '../setup-hints/setup-hint.tsx';

const reminders = [
  { value: 'off', label: 'Off', minutes: null },
  { value: '0', label: 'At the deadline', minutes: 0 },
  { value: '10', label: '10 minutes before', minutes: 10 },
  { value: '30', label: '30 minutes before', minutes: 30 },
  { value: '60', label: '1 hour before', minutes: 60 },
] as const;
function zoneLabel(zone: string) {
  const offset =
    new Intl.DateTimeFormat('en', {
      timeZone: zone,
      timeZoneName: 'longOffset',
    })
      .formatToParts(new Date())
      .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT';
  const city = (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ');
  return city + ' (' + offset + ')';
}

export function TaskSettings() {
  const session = useSession(),
    prefs = session.account?.preferences.tasks;
  const reachable = useReminderReach(session.account?.accountId ?? null);
  const [edit, setEdit] = useState<'reminder' | 'zone' | null>(null);
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const zone =
    prefs?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const automatic = prefs?.timeZoneAutomatic ?? true;
  const selectedReminder =
    reminders.find(
      (option) =>
        option.minutes === (prefs ? prefs.automaticReminderMinutes : 0),
    ) ?? reminders[1];
  const zones = Array.from(
    new Set([zone, 'UTC', ...Intl.supportedValuesOf('timeZone')]),
  ).sort();
  async function write(tasks: TaskPreferencesChange) {
    setBusy(true);
    setProblem('');
    try {
      const result = await updatePreferences({ body: { tasks } });
      if (!result.data) throw new Error();
      session.adoptPreferences(result.data);
      setEdit(null);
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
          onClick={() => setEdit('reminder')}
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
      <SettingsSection section={sectionOf(settingsSections, 'task-time-zone')}>
        <Switch
          label="Set time zone automatically"
          hint={`Follows the device you use. Now ${zoneLabel(zone)}.`}
          checked={automatic}
          disabled={busy}
          onChange={(v) =>
            void write({
              timeZoneAutomatic: v,
              ...(!v ? { timeZone: zone } : {}),
            })
          }
        />
        <SettingChoiceRow
          label="Time zone"
          help="Used when the switch is off."
          value={zoneLabel(zone)}
          stackValueOnPhone
          disabled={busy || automatic}
          onClick={() => setEdit('zone')}
        />
      </SettingsSection>
      {edit && (
        <SettingsDialog
          open
          title={edit === 'zone' ? 'Time zone' : 'Automatic reminder'}
          description={
            edit === 'zone'
              ? 'Choose a time zone for your task deadlines.'
              : 'Choose when to get a reminder.'
          }
          titleId="task-choice-title"
          onClose={() => setEdit(null)}
        >
          <DialogBody>
            <fieldset disabled={busy}>
              {edit === 'zone' ? (
                <SelectField
                  id="task-time-zone"
                  label="Time zone"
                  value={zone}
                  options={zones.map((value) => ({
                    value,
                    label: zoneLabel(value),
                  }))}
                  onChange={(timeZone) => void write({ timeZone })}
                />
              ) : (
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
              )}
            </fieldset>
            {problem && <Notice tone="problem" message={problem} />}
          </DialogBody>
        </SettingsDialog>
      )}
      {!edit && problem && <Notice tone="problem" message={problem} />}
    </Stack>
  );
}
