import type { WorkspaceBoundary } from '@tidynotebook/core';

export const maxWorkspaceCursorLength = 2048;
const tag = 'workspaces-v1';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function encodeWorkspaceCursor(position: WorkspaceBoundary): string {
  const rank = position.personal ? '1' : '0';
  const name = Buffer.from(position.name).toString('base64url');
  return `${tag}.${position.workspaceId}.${rank}${name}`;
}

export function decodeWorkspaceCursor(
  cursor: string,
): WorkspaceBoundary | null {
  if (cursor.length > maxWorkspaceCursorLength) return null;
  const [sort, workspaceId, key, ...extra] = cursor.split('.');
  if (
    sort !== tag ||
    workspaceId === undefined ||
    !uuid.test(workspaceId) ||
    key === undefined ||
    !/^[01][a-z\d_-]+$/i.test(key) ||
    extra.length !== 0
  )
    return null;
  const encodedName = key.slice(1);
  const name = Buffer.from(encodedName, 'base64url').toString('utf8');
  if (
    name.length === 0 ||
    Array.from(name).length > 200 ||
    name.includes('\0') ||
    Buffer.from(name).toString('base64url') !== encodedName
  )
    return null;
  return { workspaceId, name, personal: key[0] === '1' };
}
