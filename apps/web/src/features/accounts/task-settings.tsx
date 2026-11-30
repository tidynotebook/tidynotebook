import { useState } from 'react';
import {
  updatePreferences,
  type TaskPreferencesChange,
} from '@notesapp/api-client';
import { Notice, SelectField, Stack, Switch } from '@notesapp/ui';
import { useSession } from '../../app.tsx';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { SettingsSection } from './settings-section.tsx';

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
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const zone =
    prefs?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const automatic = prefs?.timeZoneAutomatic ?? true;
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
        <fieldset disabled={busy}>
          <SelectField
            id="automatic-reminder"
            label="Automatic reminder"
            hint="For tasks with a deadline time."
            value={
              prefs?.automaticReminderMinutes === null
                ? 'off'
                : String(prefs?.automaticReminderMinutes ?? 0)
            }
            options={reminders}
            onChange={(v) => {
              const option = reminders.find((r) => r.value === v);
              if (option)
                void write({ automaticReminderMinutes: option.minutes });
            }}
          />
        </fieldset>
        <Switch
          label="Set time zone automatically"
          hint={`Follows the device you use. Now ${zone}.`}
          checked={automatic}
          disabled={busy}
          onChange={(v) =>
            void write({
              timeZoneAutomatic: v,
              ...(!v ? { timeZone: zone } : {}),
            })
          }
        />
        <fieldset disabled={busy || automatic}>
          <SelectField
            id="task-time-zone"
            label="Time zone"
            hint="Used when the switch is off."
            value={zone}
            options={zones.map((value) => ({ value, label: value }))}
            onChange={(v) => void write({ timeZone: v })}
          />
        </fieldset>
        {problem && <Notice tone="problem" message={problem} />}
      </SettingsSection>
    </Stack>
  );
}
