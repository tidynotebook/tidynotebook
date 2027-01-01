/** The key facts a person needs, with no identifier or stored secret. */
import type { ApiKey } from '@tidynotebook/api-client';
import { relativeTime } from './relative-time.ts';

export const apiKeyExpiryChoices = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
] as const;

export type ApiKeyAccess = 'change' | 'read';

export const apiKeyAccessChoices = [
  { value: 'change', label: 'Read and change' },
  { value: 'read', label: 'Read only' },
] as const satisfies readonly { value: ApiKeyAccess; label: string }[];

export const apiKeyAccessHints: Readonly<Record<ApiKeyAccess, string>> = {
  change: 'The program can read, change, and delete your notes.',
  read: 'The program can read all your notes and change none.',
};

/**
 * The request for a new key. An older server refuses a field that it does not
 * know, so only a read-only key names its access.
 */
export function apiKeyRequest(
  name: string,
  days: string,
  access: ApiKeyAccess,
) {
  return {
    name,
    expiresInDays: Number(days),
    ...(access === 'read' ? { readOnly: true } : {}),
  };
}

export function apiKeyFacts(key: ApiKey, now: number): string {
  const expiry =
    Date.parse(key.expiresAt) <= now
      ? 'Expired'
      : `Expires ${relativeTime(key.expiresAt, now)}`;
  const use =
    key.lastUsedAt === null
      ? 'Not used yet'
      : `Last used ${relativeTime(key.lastUsedAt, now)}`;
  return `${expiry}. ${use}.`;
}

/** The facts under the name of a key in the list. */
export function apiKeyRowFacts(key: ApiKey, now: number): readonly string[] {
  return [
    ...(key.readOnly ? ['Read only'] : []),
    `Created ${relativeTime(key.createdAt, now)}`,
    key.lastUsedAt === null
      ? 'Not used yet'
      : `Last used ${relativeTime(key.lastUsedAt, now)}`,
  ];
}

export function apiKeyRevokeText(name: string): string {
  return `The program that uses ${name} loses access at once. You can create a new key later.`;
}
