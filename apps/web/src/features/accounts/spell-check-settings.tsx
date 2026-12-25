import { useRef, useState, type ReactNode } from 'react';
import { Notice, Switch } from '@tidynotebook/ui';
import { useSession, useSpellCheck } from '../../app/session.ts';
import { changePreferences } from '../../app/shown-account.ts';
import type { PageSection } from '../../lib/page-sections.ts';
import { track } from '../../lib/product-analytics.ts';
import { ReadingTimeSwitch } from './reading-time-switch.tsx';
import { SettingsSection } from './settings-section.tsx';

/**
 * The spell check of the editor, in the Editor group of Appearance and editor
 * (issue 517, item 7).
 *
 * The switch shows the choice at once and the account stores it in the
 * background. The editor reads the stored value, so a write that fails puts
 * the switch back and says so, and the two never disagree. Only the answer to
 * the last change counts, so two quick changes end on the second one.
 */
export function SpellCheckSettings({
  section,
}: {
  readonly section: PageSection;
}): ReactNode {
  const session = useSession();
  const stored = useSpellCheck();
  const [pending, setPending] = useState<boolean | null>(null);
  const [problem, setProblem] = useState('');
  const lastChange = useRef(0);

  /** Show the chosen spelling value while its latest account write completes. */
  function change(next: boolean): void {
    lastChange.current += 1;
    const current = lastChange.current;
    setPending(next);
    setProblem('');
    /** Ignore stale replies so a slow write cannot undo a later selection. */
    async function write(): Promise<void> {
      try {
        const result = await changePreferences({ spellCheck: next });
        if (current !== lastChange.current) return;
        if (result.data === undefined)
          setProblem('The spell check did not change. Try again.');
        else {
          session.adoptPreferences(result.data);
          track('settings.changed', { setting: 'spell_check' });
        }
      } catch {
        if (current === lastChange.current)
          setProblem('The spell check did not change. Try again.');
      }
      if (current === lastChange.current) setPending(null);
    }
    void write();
  }

  return (
    <SettingsSection
      section={section}
      heading="Editor"
      description="Your browser marks the words that it does not know in a note. It does not check code or addresses. The settings of your browser choose the languages."
    >
      <Switch
        label="Check spelling"
        hint="Underline words that the browser does not know."
        checked={pending ?? stored}
        onChange={change}
      />
      {problem === '' ? null : <Notice tone="problem" message={problem} />}
      <ReadingTimeSwitch />
    </SettingsSection>
  );
}
