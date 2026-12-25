import { useState } from 'react';
import {
  type PreferencesInput,
  type StartView,
} from '@tidynotebook/api-client';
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
import { useDailyNotes } from '../daily-notes/daily-notes-context.ts';
import { effectiveStartView } from '../../lib/daily-note.ts';
import { track } from '../../lib/product-analytics.ts';

const tasksView = { value: 'tasks', label: 'Today in Tasks' } as const;
const startViews: readonly { value: StartView; label: string }[] = [
  tasksView,
  { value: 'daily-note', label: "Today's daily note" },
  { value: 'notes', label: 'All notes' },
];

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

/** What opens first and the time zone: settings that apply to the whole app. */
export function GeneralSettings() {
  const session = useSession(),
    preferences = session.account?.preferences,
    tasks = preferences?.tasks;
  const [edit, setEdit] = useState<'start' | 'zone' | null>(null);
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const zone =
    tasks?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const automatic = tasks?.timeZoneAutomatic ?? true;
  const daily = useDailyNotes().settings;
  const current = effectiveStartView(
    preferences?.startView,
    daily.status === 'ready' && daily.settings.openOnStart,
  );
  const start = startViews.find((view) => view.value === current) ?? tasksView;
  // Before a choice, the dialog shows the default as its own value, so a
  // pick of any view saves it.
  const unset = preferences?.startView == null;
  const choices = unset
    ? [{ value: '', label: 'Default, ' + start.label }, ...startViews]
    : startViews;
  const zones = Array.from(
    new Set([zone, 'UTC', ...Intl.supportedValuesOf('timeZone')]),
  ).sort();
  async function write(body: PreferencesInput) {
    setBusy(true);
    setProblem('');
    try {
      const result = await changePreferences(body);
      if (!result.data) throw new Error();
      session.adoptPreferences(result.data);
      track('settings.changed', { setting: 'other' });
      setEdit(null);
    } catch {
      setProblem('The setting did not change. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack gap={4}>
      <SettingsSection
        section={sectionOf(settingsSections, 'start-view')}
        heading="Start view"
      >
        <SettingChoiceRow
          label="Open first"
          help="What the app shows when you open it."
          value={start.label}
          disabled={busy}
          onClick={() => setEdit('start')}
        />
      </SettingsSection>
      <SettingsSection section={sectionOf(settingsSections, 'task-time-zone')}>
        <Switch
          label="Set time zone automatically"
          hint={`Follows the device you use. Now ${zoneLabel(zone)}.`}
          checked={automatic}
          disabled={busy}
          onChange={(v) =>
            void write({
              tasks: {
                timeZoneAutomatic: v,
                ...(!v ? { timeZone: zone } : {}),
              },
            })
          }
        />
        <SettingChoiceRow
          label="Time zone"
          help="For task deadlines and today's daily note. Used when the switch is off."
          value={zoneLabel(zone)}
          stackValueOnPhone
          disabled={busy || automatic}
          onClick={() => setEdit('zone')}
        />
      </SettingsSection>
      {edit && (
        <SettingsDialog
          open
          title={edit === 'zone' ? 'Time zone' : 'Start view'}
          description={
            edit === 'zone'
              ? 'Choose a time zone for your task deadlines.'
              : 'Choose what opens when you open the app.'
          }
          titleId="general-choice-title"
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
                  onChange={(timeZone) => void write({ tasks: { timeZone } })}
                />
              ) : (
                <SelectField
                  id="start-view"
                  label="Open first"
                  value={unset ? '' : start.value}
                  options={choices}
                  onChange={(value) => {
                    const view = startViews.find(
                      (item) => item.value === value,
                    );
                    if (view) void write({ startView: view.value });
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
