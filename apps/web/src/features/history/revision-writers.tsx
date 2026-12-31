import { Inline, PresenceAvatar } from '@tidynotebook/ui';
import type { HistoryRevisionItem } from '@tidynotebook/api-client';
import { workspacePresenceColor } from '@tidynotebook/core';
import type { ReactNode } from 'react';
import { connectedAppMark } from '../../lib/connected-apps.ts';
import { initialOf } from '../../lib/initial.ts';

/** Ends a part, so that the next line never starts with it. */
function Separator(): ReactNode {
  return <span aria-hidden="true">{'\u00a0·'}</span>;
}

/**
 * What a version changed, its people, and the connected app that wrote it for
 * them. The server gives no person for a version in which it only updated
 * links.
 */
export function RevisionWriters({
  reading,
  revision,
  expanded,
}: {
  readonly reading: string;
  readonly revision: HistoryRevisionItem;
  readonly expanded: boolean;
}): ReactNode {
  const { app, contributors } = revision;
  const appSeparator = app === undefined ? null : <Separator />;
  return (
    <>
      <span className="truncate max-md:whitespace-normal">
        {reading}
        {contributors === undefined ? appSeparator : <Separator />}
      </span>
      {contributors === undefined ? null : contributors.length === 0 ? (
        <span className="shrink-0">Links updated{appSeparator}</span>
      ) : (
        <RevisionContributors
          contributors={contributors}
          expanded={expanded}
          end={appSeparator}
        />
      )}
      {app === undefined ? null : <RevisionApp name={app.name} />}
    </>
  );
}

function RevisionContributors({
  contributors,
  expanded,
  end,
}: {
  readonly contributors: NonNullable<HistoryRevisionItem['contributors']>;
  readonly expanded: boolean;
  /** Stands beside the last person, also on a new line. */
  readonly end: ReactNode;
}): ReactNode {
  return (
    <Inline
      as="span"
      gap={2}
      wrap={expanded}
      className={
        expanded ? 'text-secondary text-muted' : 'min-w-0 overflow-hidden'
      }
    >
      {contributors.map((person, index) => {
        const name = person.formerMember
          ? 'Former member'
          : (person.displayName ?? 'Member');
        const slot = person.colorSlot ?? 0;
        return (
          <Inline
            as="span"
            gap={1}
            key={person.accountId ?? index}
            className="min-w-0"
          >
            <PresenceAvatar
              pending={person.formerMember ?? false}
              slot={slot}
              color={workspacePresenceColor(slot)}
            >
              {person.formerMember ? '?' : initialOf(name)}
            </PresenceAvatar>
            <span className="truncate" data-tooltip={name}>
              {name}
            </span>
            {index === contributors.length - 1 && end}
          </Inline>
        );
      })}
    </Inline>
  );
}

function RevisionApp({ name }: { readonly name: string | null }): ReactNode {
  const mark = connectedAppMark(name);
  return (
    <span className="truncate" data-tooltip={mark.hint}>
      {mark.text}
    </span>
  );
}
