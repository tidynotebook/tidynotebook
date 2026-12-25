import type { ReactNode } from 'react';
import { Button, Inline, SignOutIcon } from '@tidynotebook/ui';
import { signedInSentence } from '../../lib/locked-words.ts';

/**
 * The account that is signed in, and Sign out, under the card of a screen
 * that keeps a person out of the notes.
 *
 * Sign out leaves the screen and changes nothing of the account, so it sits
 * outside the card with the other ways out, and the card keeps the choices
 * about the account. `signedInSentence` decides the words.
 */
export function SignedInFooter({
  email,
  disabled,
  onSignOut,
}: {
  readonly email: string | null | undefined;
  readonly disabled: boolean;
  readonly onSignOut: () => void;
}): ReactNode {
  const sentence = signedInSentence(email);
  return (
    <Inline gap={2} align="center" justify="between" as="div">
      <p
        className="m-0 min-w-0 truncate text-secondary text-muted"
        data-tooltip={sentence}
      >
        {sentence}
      </p>
      <Button
        variant="secondary"
        size="compact"
        icon={<SignOutIcon />}
        disabled={disabled}
        onClick={onSignOut}
      >
        Sign out
      </Button>
    </Inline>
  );
}
