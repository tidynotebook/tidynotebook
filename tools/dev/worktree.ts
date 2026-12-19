/** The name, the address and the database of one worktree. */
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';

/** A failure that states what to do, so no stack belongs to it. */
export class DevError extends Error {}

/** What the comment on a development database records. */
export type Registration = {
  readonly worktree: string;
  readonly host: string;
  readonly port: number;
};

/** One development database of the server. */
export type DevDatabase = {
  readonly name: string;
  readonly registration: Registration | null;
};

export const databasePrefix = 'notesapp_dev_';

// Every port of this range opens in a browser and is below the ports that the
// operating system gives to outgoing connections.
const firstPort = 7200;
const portsEach = 4;
const blocks = 200;

function digest(worktree: string): Buffer {
  return createHash('sha256').update(worktree).digest();
}

/** A label that a host name and a database name can both hold. */
function label(worktree: string): string {
  return (
    basename(worktree)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-/, '')
      .slice(0, 40)
      .replace(/-$/, '') || 'worktree'
  );
}

/** The database of a worktree. The hash keeps two folders of one name apart. */
export function databaseOf(worktree: string): string {
  const suffix = digest(worktree).toString('hex').slice(0, 8);
  return `${databasePrefix}${label(worktree).replaceAll('-', '_')}_${suffix}`;
}

/** The key of the lock that one running copy of a worktree holds. */
export function lockOf(worktree: string): number {
  return digest(worktree).readUInt32BE() >>> 1;
}

/** The folder of the secrets and the stored files of a worktree. */
export function stateOf(worktree: string): string {
  return join(worktree, '.local-app/dev');
}

export function originOf(address: Pick<Registration, 'host' | 'port'>): string {
  return `http://${address.host}:${String(address.port)}`;
}

/** The comment of a database, or `null` when `pnpm dev` did not write it. */
export function readRegistration(text: string | null): Registration | null {
  if (text === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  if (!('worktree' in value) || !('host' in value) || !('port' in value))
    return null;
  const { worktree, host, port } = value;
  return typeof worktree === 'string' &&
    typeof host === 'string' &&
    typeof port === 'number'
    ? { worktree, host, port }
    : null;
}

/**
 * The address of a worktree. It keeps the address that it has, unless another
 * program holds one of its ports.
 *
 * The host name differs for each worktree, because a browser sends a cookie to
 * every port of one host name, and two worktrees would then sign each other
 * out.
 */
export async function addressOf(
  worktree: string,
  registrations: readonly Registration[],
  isFree: (port: number) => Promise<boolean>,
): Promise<Registration> {
  const own = registrations.find((one) => one.worktree === worktree);
  const others = registrations.filter((one) => one.worktree !== worktree);
  const name = label(worktree);
  const suffix = digest(worktree).toString('hex').slice(0, 8);
  const host =
    own?.host ??
    (others.some((one) => one.host === `${name}.localhost`)
      ? `${name}-${suffix}.localhost`
      : `${name}.localhost`);
  const first = digest(worktree).readUInt32BE() % blocks;
  const candidates = Array.from(
    { length: blocks },
    (_, index) => firstPort + ((first + index) % blocks) * portsEach,
  );
  for (const port of own === undefined ? candidates : [own.port, ...candidates])
    if (
      !others.some((one) => one.port === port) &&
      (await isFree(port)) &&
      (await isFree(port + 1))
    )
      return { worktree, host, port };
  throw new DevError(
    `No port is free between ${String(firstPort)} and ${String(firstPort + blocks * portsEach - 1)}.`,
  );
}

/** Refuses to drop a database that `pnpm dev` did not make for this worktree. */
export function assertOwnDatabase(
  worktree: string,
  database: DevDatabase,
): void {
  if (
    database.name !== databaseOf(worktree) ||
    database.registration?.worktree !== worktree
  )
    throw new DevError(
      `The database ${database.name} has no record that "pnpm dev" made it for this worktree, so it stays. Look at it before you drop it yourself.`,
    );
}
