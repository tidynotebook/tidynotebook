import type { ReactNode } from 'react';
import { updateProfile } from '@tidynotebook/api-client';
import { SettingTextRow, type PageSection } from '@tidynotebook/ui';
import { formFailure } from '../../app/problem-message.ts';
import { useSession } from '../../app/session.ts';
import { profileNameProblem } from '../../lib/accounts.ts';
import { forgetLostSetting, loseSetting } from '../../lib/lost-setting.ts';
import { SettingRow, SettingsSection } from './settings-section.tsx';

/**
 * The name a person can change and the sign-in address they can read, as
 * two rows.
 */
export function ProfileSettings({
  section,
}: {
  readonly section: PageSection;
}): ReactNode {
  const session = useSession();
  const { accountId = null, name, email } = session.account ?? {};
  /** Saves the name, then updates the account and its avatar together. */
  const save = async (text: string): Promise<string> => {
    forgetLostSetting('Name');
    const next = text.trim();
    const result = await updateProfile({ body: { name: next } });
    if (result.data === undefined) return formFailure(result.error);
    session.adoptProfileName(next);
    return '';
  };
  return (
    <SettingsSection
      section={section}
      description="Your name appears with your account. Use your email address to sign in."
    >
      <SettingTextRow
        id="profile-name"
        label="Name"
        value={name ?? ''}
        autoComplete="name"
        problemOf={(text) => profileNameProblem(text) ?? ''}
        onSave={save}
        onLost={(text) => loseSetting(accountId, 'Name', text)}
      />
      <SettingRow
        label="Email"
        help="Use this address to sign in."
        value={email ?? 'No address linked'}
        stackValueOnPhone
      />
    </SettingsSection>
  );
}
