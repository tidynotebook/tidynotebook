/** A client name is a claim. No stored identifier or instant is shown. */
import type { ConnectedApp } from '@tidynotebook/api-client';
import {
  oauthAreas,
  oauthClientIdentity,
  withoutHiddenCharacters,
} from '@tidynotebook/core';
import { relativeTime } from './relative-time.ts';

/** The name that an app gives itself, as a person can see it. */
export function claimedAppName(name: string | null | undefined): string {
  return withoutHiddenCharacters(name ?? '').trim();
}

export function connectedAppName(
  app: Pick<ConnectedApp, 'clientName'>,
): string {
  return claimedAppName(app.clientName) || 'Unnamed app';
}

const maxShownName = 40;

/** The words for a version that an app made. Only its owner gets a name. */
export function connectedAppMark(name: string | null): {
  readonly text: string;
  readonly hint: string;
} {
  const points = Array.from(claimedAppName(name));
  if (points.length === 0)
    return {
      text: 'through a connected app',
      hint: 'A connected app made this version',
    };
  const shown =
    points.length > maxShownName
      ? `${points.slice(0, maxShownName).join('').trimEnd()}...`
      : points.join('');
  return {
    text: `through ${shown}`,
    hint: `An app that calls itself ${shown} made this version`,
  };
}

export function connectedAppIdentity(app: ConnectedApp): string {
  const identity = oauthClientIdentity(app.clientId);
  return identity.kind === 'cimd'
    ? `Client identity: ${identity.host}.`
    : 'Client identity: Not verified.';
}

/** The server writes the time of a use only once in a while. */
function lastUse(instant: string, now: number): string {
  const ago = relativeTime(instant, now);
  return ago === 'just now' ? `Last used ${ago}` : `Last used about ${ago}`;
}

export function connectedAppFacts(app: ConnectedApp, now: number): string {
  const access = oauthAreas
    .filter((area) => app.scopes.some((scope) => scope === area + ':read'))
    .map(
      (area) =>
        (app.scopes.some((scope) => scope === area + ':write')
          ? 'Read and write '
          : 'Read ') + area,
    )
    .join('. ');
  const use =
    app.lastUsedAt === null ? 'Not used yet' : lastUse(app.lastUsedAt, now);
  return `${access} in all your workspaces. ${use}.`;
}

export function connectedAppRevokeText(name: string): string {
  return `The app that claims the name ${name} loses access at once, and its list of changes goes away. Version history keeps the changes. You can connect the app again later.`;
}

/** Close returns to the invoking row. A removed row gives way to the first row. */
export function connectedAppFocusOrder(
  apps: readonly ConnectedApp[],
  grantId: string,
): readonly string[] {
  return [
    grantId,
    ...apps.filter((app) => app.grantId !== grantId).map((app) => app.grantId),
  ];
}
