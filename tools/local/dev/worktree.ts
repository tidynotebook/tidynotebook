/** The name, the address and the database of one worktree. */
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { basename, join } from 'node:path';

/** A failure that states what to do, so no stack belongs to it. */
export class DevError extends Error {}

/** The two commands that run the application of a worktree. */
export type Command = 'dev' | 'preview';

/** What the comment on a development database records. */
export type Registration = {
  readonly worktree: string;
  readonly host: string;
  /** The first port of the block of the worktree. */
  readonly port: number;
};

/** One development database of the server. */
export type DevDatabase = {
  readonly name: string;
  readonly comment: string | null;
  readonly registration: Registration | null;
};

export const databasePrefix = 'notesapp_dev_';

// Every port of this range opens in a browser and is below the ports that the
// operating system gives to outgoing connections. A block holds the web address
// of `pnpm dev`, its server, the address of `pnpm preview`, and one free port.
const firstPort = 7200;
const portsEach = 4;
const blocks = 200;

function digest(worktree: string): Buffer {
  return createHash('sha256').update(worktree).digest();
}

/** A label that a host name and a database name can both hold. */
function label(name: string): string {
  return (
    name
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
  return `${databasePrefix}${label(basename(worktree)).replaceAll('-', '_')}_${suffix}`;
}

/** The key of the lock that one running copy of a worktree holds. */
export function lockOf(worktree: string): number {
  return digest(worktree).readUInt32BE() >>> 1;
}

/** The folder of the secrets and the stored files of a worktree. */
export function stateOf(worktree: string): string {
  return join(worktree, '.local-app/dev');
}

/**
 * The address of a command in the browser.
 *
 * The port differs, because a browser keeps the service worker and the cache
 * of the built application for one origin, and it would serve them in
 * `pnpm dev` too. The host name is the same, so one session signs in to both.
 */
export function originOf(address: Registration, command: Command): string {
  const port = command === 'dev' ? address.port : previewPortOf(address);
  return `http://${address.host}:${String(port)}`;
}

/** The port of the server behind Vite. */
export function serverPortOf(address: Registration): number {
  return address.port + 1;
}

export function previewPortOf(address: Registration): number {
  return address.port + 2;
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
 * program holds one of its ports. `name` gives a new worktree its host name.
 *
 * The host name differs for each worktree, because a browser sends a cookie to
 * every port of one host name, and two worktrees would then sign each other
 * out.
 */
export async function addressOf(
  worktree: string,
  name: string,
  registrations: readonly Registration[],
  isFree: (port: number) => Promise<boolean>,
): Promise<Registration> {
  const own = registrations.find((one) => one.worktree === worktree);
  const others = registrations.filter((one) => one.worktree !== worktree);
  const first = label(name);
  const suffix = digest(worktree).toString('hex').slice(0, 8);
  const host =
    own?.host ??
    (others.some((one) => one.host === `${first}.localhost`)
      ? `${first}-${suffix}.localhost`
      : `${first}.localhost`);
  const block = digest(worktree).readUInt32BE() % blocks;
  const candidates = Array.from(
    { length: blocks },
    (_, index) => firstPort + ((block + index) % blocks) * portsEach,
  );
  for (const port of own === undefined
    ? candidates
    : [own.port, ...candidates]) {
    if (others.some((one) => one.port === port)) continue;
    const address = { worktree, host, port };
    const ports = [port, serverPortOf(address), previewPortOf(address)];
    if ((await Promise.all(ports.map(isFree))).every(Boolean)) return address;
  }
  throw new DevError(
    `No port is free between ${String(firstPort)} and ${String(firstPort + blocks * portsEach - 1)}.`,
  );
}

/**
 * Whether the folder of a worktree does not exist.
 *
 * A folder that this account cannot read can exist, and it belongs to another
 * person who uses the same server.
 */
export function isRemoved(worktree: string): boolean {
  try {
    return statSync(worktree, { throwIfNoEntry: false }) === undefined;
  } catch {
    return false;
  }
}

/** The databases that `pnpm dev` made for worktrees that do not exist. */
export function databasesOfRemoved(
  databases: readonly DevDatabase[],
  removed: (worktree: string) => boolean,
): { readonly name: string; readonly worktree: string }[] {
  return databases.flatMap(({ name, registration }) =>
    registration !== null &&
    name === databaseOf(registration.worktree) &&
    removed(registration.worktree)
      ? [{ name, worktree: registration.worktree }]
      : [],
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
