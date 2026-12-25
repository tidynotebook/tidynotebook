import { Inline, PresenceAvatar } from '@tidynotebook/ui';
import type { HistoryRevisionItem } from '@tidynotebook/api-client';
import { workspacePresenceColor } from '@tidynotebook/core';
import type { ReactNode } from 'react';
import { connectedAppMark } from '../../lib/connected-apps.ts';
import { initialOf } from '../../lib/initial.ts';

/**
 * The people of a version, and the connected app that wrote it for them. The
 * server gives no person for a version in which it only updated links.
 */
export function RevisionWriters({
  revision,
  expanded,
}: {
  readonly revision: HistoryRevisionItem;
  readonly expanded: boolean;
}): ReactNode {
  return (
    <>
      {revision.contributors?.length ? (
        <>
          <span aria-hidden="true">·</span>
          <RevisionContributors
            contributors={revision.contributors}
            expanded={expanded}
          />
        </>
      ) : revision.contributors === undefined ? null : (
        <>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">Links updated</span>
        </>
      )}
      {revision.app === undefined ? null : (
        <RevisionApp name={revision.app.name} />
      )}
    </>
  );
}

function RevisionContributors({
  contributors,
  expanded,
}: {
  readonly contributors: NonNullable<HistoryRevisionItem['contributors']>;
  readonly expanded: boolean;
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
          </Inline>
        );
      })}
    </Inline>
  );
}

function RevisionApp({ name }: { readonly name: string | null }): ReactNode {
  const mark = connectedAppMark(name);
  return (
    <>
      <span aria-hidden="true">·</span>
      <span className="truncate" data-tooltip={mark.hint}>
        {mark.text}
      </span>
    </>
  );
}
