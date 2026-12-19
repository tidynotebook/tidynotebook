import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  CheckIcon,
  Inline,
  Notice,
  ReadOnlyField,
  Stack,
} from '@tidynotebook/ui';
import {
  type CopyProblem,
  inviteLinkCopied,
} from './use-workspace-invite-copy.ts';

export function InviteCopyProblem({
  problem,
}: {
  readonly problem: CopyProblem;
}): ReactNode {
  const id = useId();
  return (
    <Stack gap={3}>
      <Notice tone="problem" message={problem.message} />
      {problem.url ? (
        <ReadOnlyField
          id={id}
          label="Invitation link"
          value={problem.url}
          takeFocus
        />
      ) : null}
    </Stack>
  );
}

export function CopyInviteButton({
  copy,
}: {
  readonly copy: () => Promise<boolean>;
}): ReactNode {
  const [copied, setCopied] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  return (
    <>
      <Button
        label={copied ? 'Copied!' : 'Copy link'}
        size="compact"
        variant="secondary"
        onClick={() => {
          if (pending.current || copied) return;
          pending.current = true;
          void copy()
            .then(setCopied)
            .finally(() => {
              pending.current = false;
            });
        }}
      >
        <span className="grid whitespace-nowrap" aria-hidden="true">
          <span
            className={`col-start-1 row-start-1 ${copied ? 'invisible' : ''}`}
          >
            Copy link
          </span>
          <Inline
            as="span"
            gap={1}
            align="center"
            className={`col-start-1 row-start-1 ${copied ? '' : 'invisible'}`}
          >
            <CheckIcon />
            Copied!
          </Inline>
        </span>
      </Button>
      <span className="sr-only" role="status">
        {copied ? inviteLinkCopied : ''}
      </span>
    </>
  );
}
