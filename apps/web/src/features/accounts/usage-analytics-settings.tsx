/**
 * The product analytics choice of the account, in the Profile page.
 *
 * The section shows only when the operator turned analytics on, because the
 * choice changes nothing on an installation that sends no event. The switch
 * shows the choice at once and the account stores it in the background. A
 * write that fails puts the switch back and says so. Only the answer to the
 * last change counts, so two quick changes end on the second one.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Notice, Switch } from '@notesapp/ui';
import { getSetupStatus, updatePreferences } from '@notesapp/api-client';

import { useSession } from '../../app.tsx';
import { browserRefusesTracking } from '../../lib/analytics.ts';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { SettingsSection } from './settings-section.tsx';

const changeProblem = 'Usage analytics did not change. Try again.';

/** True when the installation sends product analytics events. */
function useInstallationAnalytics(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void getSetupStatus().then((result) => {
      if (!cancelled) setEnabled((result.data?.analytics ?? null) !== null);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return enabled;
}

function browserSendsPrivacySignal(): boolean {
  if (typeof navigator === 'undefined') return false;
  const globalPrivacyControl: unknown = Reflect.get(
    navigator,
    'globalPrivacyControl',
  );
  return browserRefusesTracking({
    doNotTrack: navigator.doNotTrack,
    globalPrivacyControl: globalPrivacyControl === true,
  });
}

export function UsageAnalyticsSettings(): ReactNode {
  const session = useSession();
  const enabled = useInstallationAnalytics();
  const stored = session.account?.preferences.usageAnalytics ?? false;
  const [pending, setPending] = useState<boolean | null>(null);
  const [problem, setProblem] = useState('');
  const lastChange = useRef(0);

  function change(next: boolean): void {
    lastChange.current += 1;
    const current = lastChange.current;
    setPending(next);
    setProblem('');
    async function write(): Promise<void> {
      try {
        const result = await updatePreferences({
          body: { usageAnalytics: next },
        });
        if (current !== lastChange.current) return;
        if (result.data === undefined) setProblem(changeProblem);
        else session.adoptPreferences(result.data);
      } catch {
        if (current === lastChange.current) setProblem(changeProblem);
      }
      if (current === lastChange.current) setPending(null);
    }
    void write();
  }

  if (!enabled) return null;
  return (
    <SettingsSection section={sectionOf(settingsSections, 'usage-analytics')}>
      <Switch
        label="Send usage analytics"
        hint="Shows which features people use. Turn off to stop all usage events from your account."
        checked={pending ?? stored}
        onChange={change}
      />
      <Notice
        tone="info"
        message={`An event does not contain your notes, titles, file names, email address or network address. ${
          browserSendsPrivacySignal()
            ? 'This browser sends Do Not Track or Global Privacy Control, so the server sends no usage events for it.'
            : 'When a browser sends Do Not Track or Global Privacy Control, the server sends no usage events for it.'
        }`}
      />
      {problem === '' ? null : <Notice tone="problem" message={problem} />}
    </SettingsSection>
  );
}
