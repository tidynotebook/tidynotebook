/**
 * The values that several queries of the identity store read. An unexpected
 * value of a role or a state is a defect, so its reader throws.
 */
import {
  accountStates,
  installationRoles,
  isWorkspaceIconColor,
  OperationalError,
  workspaceRoles,
  type AccountState,
  type InstallationRole,
  type Role,
  type WorkspaceIcon,
} from '@tidynotebook/core';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const roles: readonly Role[] = workspaceRoles;

function isRole(value: string): value is Role {
  return roles.some((role) => role === value);
}

/** Rejects an identifier that is not a UUID before it reaches SQL. */
export function assertUuid(value: string, what: string): void {
  if (!uuidPattern.test(value)) {
    throw new OperationalError(
      'unexpected',
      `Tidy Notebook: ${what} is not a UUID; the transport must validate it.`,
    );
  }
}

/** Narrows a stored role string. An unexpected value is a defect. */
export function asRole(value: string): Role {
  if (!isRole(value)) {
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: a membership row holds an unknown role.',
    );
  }
  return value;
}

/** Narrows the answer of a database function to one of its known values. */
export function oneOf<T extends string>(
  known: readonly T[],
  value: string | null | undefined,
): T {
  const found = known.find((candidate) => candidate === value);
  if (found === undefined)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: a database function gave an unknown answer.',
    );
  return found;
}

/** Narrows a stored installation role. An unexpected value is a defect. */
export function asInstallationRole(value: string): InstallationRole {
  const known = installationRoles.find((role) => role === value);
  if (known === undefined)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: an account row holds an unknown installation role.',
    );
  return known;
}

/** Narrows a stored account state. An unexpected value is a defect. */
export function asAccountState(value: string): AccountState {
  const known = accountStates.find((state) => state === value);
  if (known === undefined)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: an account row holds an unknown state.',
    );
  return known;
}

/** An instant that the driver read, as an ISO 8601 text. */
export function isoOf(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

/**
 * The custom mark of a workspace row.
 *
 * The check constraint limits the colour, so an unknown colour can only come
 * from a newer server and reads as the default.
 */
export function storedIcon(row: {
  icon_text: string | null;
  icon_color: string | null;
}): WorkspaceIcon {
  return {
    text: row.icon_text,
    color: isWorkspaceIconColor(row.icon_color) ? row.icon_color : null,
  };
}
