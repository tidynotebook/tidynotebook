import { buttonClassName } from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useSession } from '../app/session.ts';
import { useDocumentTitle } from './document-title.ts';
import { StartupScreen } from './startup-screen.ts';

/**
 * The answer to the address of a workspace that the account does not hold.
 *
 * One text covers a workspace of other people, a deleted one and one that
 * never was, so the page does not tell a stranger which workspaces exist.
 */
export function NoWorkspaceAccess({
  home,
}: {
  readonly home: string;
}): ReactNode {
  const email = useSession().account?.email;
  const title = 'You cannot open this workspace';
  useDocumentTitle(title);
  return (
    <StartupScreen
      problem={{
        title,
        description: `${email ? `You are signed in as ${email}. ` : ''}Ask the person who sent you the link for an invitation, or sign in with another account.`,
        actions: (
          <Link
            className={buttonClassName({ variant: 'primary' })}
            to={`/w/${home}`}
          >
            Go to my notes
          </Link>
        ),
      }}
    />
  );
}
