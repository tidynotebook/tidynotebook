import {
  Stack,
  ActionGroup,
  Inline,
  Grid,
  Inset,
  Button,
  Notice,
  SectionHeading,
} from '@tidynotebook/ui';
/** The consent screen uses client facts as text, never as markup or a link. */
import { oauthAreas } from '@tidynotebook/core';
import type { ReactNode } from 'react';

import { AuthFrame } from '../accounts/accounts.tsx';
import {
  oauthAccessChoices,
  type OAuthAccess,
  type OAuthConsentFacts,
} from '../../lib/oauth-consent.ts';

export function OAuthConsentView({
  facts,
  access,
  busy,
  error,
  onAccess,
  onAnswer,
}: {
  readonly facts: OAuthConsentFacts;
  readonly access: OAuthAccess;
  readonly busy: boolean;
  readonly error: string;
  readonly onAccess: (access: OAuthAccess) => void;
  readonly onAnswer: (accept: boolean) => void;
}): ReactNode {
  const noAccess = access.notes === 'none' && access.tasks === 'none';
  return (
    <AuthFrame title="Allow account access">
      <Stack gap={4} as="dl" className="text-body">
        <div>
          <dt className="text-body text-strong">The client calls itself</dt>
          <dd className="m-0 break-words text-strong">
            <bdi>{facts.claimedName}</bdi>
          </dd>
        </div>
        <div>
          <dt className="text-body text-strong">Client identity</dt>
          <dd className="m-0 break-words text-strong">
            {facts.clientHost === null ? (
              'Not verified. This client registers itself.'
            ) : (
              <bdi>{facts.clientHost}</bdi>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-body text-strong">Your answer goes to</dt>
          <dd className="m-0 break-words text-strong">
            {facts.redirectHost === null ? (
              'An app on this computer'
            ) : (
              <bdi>{facts.redirectHost}</bdi>
            )}
          </dd>
        </div>
      </Stack>
      {facts.localWarning === null ? null : (
        <Notice message={facts.localWarning} />
      )}
      <p className="text-body text-muted">
        Choose what this app can do in your workspaces.
      </p>
      <p className="text-body text-muted">{facts.duration}</p>
      <Inline gap={2} align="center" wrap>
        <span>Set all</span>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() =>
            onAccess({
              notes: facts.requested.notes === 'none' ? 'none' : 'read',
              tasks: facts.requested.tasks === 'none' ? 'none' : 'read',
            })
          }
        >
          Read only
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => onAccess(facts.requested)}
        >
          Everything asked
        </Button>
      </Inline>
      <Stack
        gap={0}
        className="divide-y divide-edge-line rounded-md border border-edge-line"
      >
        {oauthAreas.map((area) => (
          <Inset key={area} padX={3} padY={3}>
            <Stack gap={2}>
              <SectionHeading
                id={'consent-area-' + area}
                label={area === 'notes' ? 'Notes' : 'Tasks'}
              />
              <p className="text-body text-muted">
                {area === 'notes'
                  ? 'Read, create, change and move notes to Trash.'
                  : 'Read, create, change and complete tasks, and set reminders.'}
              </p>
              <Grid
                role="group"
                aria-labelledby={'consent-area-' + area}
                gap={1}
                pad={1}
                className="grid-flow-col rounded-lg bg-hover"
              >
                {oauthAccessChoices.map(({ value, label }) => (
                  <Button
                    key={value}
                    size="segment"
                    variant={access[area] === value ? 'primary' : 'ghost'}
                    ariaPressed={access[area] === value}
                    disabled={
                      busy ||
                      (value !== 'none' && facts.requested[area] === 'none') ||
                      (value === 'write' && facts.requested[area] !== 'write')
                    }
                    onClick={() => onAccess({ ...access, [area]: value })}
                  >
                    <span className="whitespace-normal wrap-anywhere">
                      {label}
                    </span>
                  </Button>
                ))}
              </Grid>
            </Stack>
          </Inset>
        ))}
      </Stack>
      {error === '' ? null : <Notice tone="problem" message={error} />}
      <ActionGroup>
        {noAccess ? (
          <p id="consent-access-help" className="text-body text-muted">
            Choose access for at least one area.
          </p>
        ) : null}
        <Button
          full
          aria-describedby={noAccess ? 'consent-access-help' : undefined}
          disabled={busy || noAccess}
          onClick={() => {
            onAnswer(true);
          }}
        >
          Allow
        </Button>
        <Button
          full
          variant="secondary"
          disabled={busy}
          onClick={() => {
            onAnswer(false);
          }}
        >
          Cancel
        </Button>
      </ActionGroup>
    </AuthFrame>
  );
}
