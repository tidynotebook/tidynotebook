import type { ReactNode } from 'react';
import {
  avatarClassName,
  FileTextIcon,
  Inset,
  Menu,
  usePhonePicker,
  type MenuItem,
} from '@tidynotebook/ui';
import { useSession } from '../app/session.ts';
import { useTheme } from '../app/theme.ts';
import type { OpenPortal } from '../features/accounts/open-portal.ts';
import { planActionPath, planMenuLabel } from '../lib/hosted-plan.ts';
import { initialOf } from '../lib/initial.ts';
import { nextThemeChoice, themeChoices } from '../lib/theme-choice.ts';
import { actionIcon } from './action-icons.tsx';
import { shortcutsKeys } from './frame-keys.ts';
import { KeyHint } from './key-hint.tsx';
import { preloadSettings } from './settings-modules.ts';

/** The menu behind the avatar of the person. */
export function AccountMenu({
  portal,
  openSettings,
  openShortcuts,
  signOut,
  isSigningOut,
}: {
  readonly portal: OpenPortal;
  readonly openSettings: (page?: string) => void;
  readonly openShortcuts: () => void;
  readonly signOut: () => void;
  readonly isSigningOut: boolean;
}): ReactNode {
  const { account } = useSession();
  const theme = useTheme();
  const phone = usePhonePicker();
  const plan = account?.hostedPlan;
  // The avatar shows the first letter of the person, so the accessible name
  // holds the whole name: a control whose visible text is one letter has to
  // keep that letter inside its name (WCAG 2.5.3).
  const name = account?.name ?? account?.email ?? '';
  const { name: themeName, icon: themeIcon } = themeChoices[theme.choice];
  const items: MenuItem[] = [];
  if (plan !== undefined)
    items.push({
      id: 'plan-and-billing',
      label: planMenuLabel(plan.id),
      icon: <FileTextIcon />,
      onSelect: () => openSettings('billing'),
    });
  if (plan?.canUpgrade && plan.id === 'free')
    items.push({
      id: 'upgrade',
      label: 'Upgrade',
      inlineAction: true,
      disabled: portal.busy,
      onSelect: () => {
        void portal.open(planActionPath('upgrade'), true);
      },
    });
  items.push(
    {
      id: 'theme',
      label: 'Theme',
      hint: themeName,
      icon: actionIcon(themeIcon),
      onSelect: () => theme.setChoice(nextThemeChoice(theme.choice)),
    },
    {
      id: 'settings',
      label: 'Settings',
      onIntent: () => {
        void preloadSettings().catch(() => {});
      },
      hint: <KeyHint keys="Cmd or Ctrl + ," />,
      icon: actionIcon('settings'),
      onSelect: () => openSettings(),
    },
  );
  if (!phone)
    items.push({
      id: 'shortcuts',
      label: 'Keyboard shortcuts',
      hint: <KeyHint keys={shortcutsKeys} />,
      icon: actionIcon('keyboard'),
      onSelect: openShortcuts,
    });
  return (
    <Menu
      label={name === '' ? 'Account' : `Account: ${name}`}
      tooltip="Account"
      icon={<span className={avatarClassName()}>{initialOf(name)}</span>}
      header={
        <>
          <p className="m-0 truncate text-title-header text-strong">{name}</p>
          {account?.email && account.email !== name ? (
            <p className="m-0 truncate text-secondary text-muted">
              {account.email}
            </p>
          ) : null}
        </>
      }
      items={items}
      // Sign out is the one row that ends the session, so it sits below the
      // others with space between, which is what a pinned row of a menu is.
      pinned={[
        {
          id: 'sign-out',
          label: isSigningOut ? 'Signing out' : 'Sign out',
          disabled: isSigningOut,
          icon: actionIcon('sign-out'),
          onSelect: signOut,
        },
      ]}
      information={
        <Inset pad={2}>
          <app-version />
        </Inset>
      }
      compact
      trigger="avatar"
    />
  );
}
