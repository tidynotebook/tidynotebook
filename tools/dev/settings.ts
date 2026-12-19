/** The settings and the secrets of the server of one worktree. */
import { createECDH, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import {
  authRole,
  developmentPasswords,
  runtimeRole,
} from '@tidynotebook/storage-server';
import { databaseUrl, type serverOf } from './postgres.ts';
import {
  databaseOf,
  originOf,
  previewPortOf,
  serverPortOf,
  stateOf,
  type Command,
  type Registration,
} from './worktree.ts';

/** The first account. The scripts of `tests/browser` sign in with it too. */
export const account = {
  email: 'owner@example.com',
  password: 'Workspace notes test 2026!',
};

function newSecrets(): string {
  const push = createECDH('prime256v1');
  push.generateKeys();
  return [
    `TIDYNOTEBOOK_AUTH_SECRET=${randomBytes(32).toString('base64url')}`,
    `TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY=${push.getPublicKey('base64url')}`,
    `TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY=${push.getPrivateKey('base64url')}`,
    '',
  ].join('\n');
}

/**
 * The settings file of a worktree. The first start writes the secrets to it,
 * and a person can add a setting of the server to it.
 */
function settingsOf(state: string): NodeJS.Dict<string> {
  const file = join(state, 'server.env');
  if (!existsSync(file)) writeFileSync(file, newSecrets(), { mode: 0o600 });
  return parseEnv(readFileSync(file, 'utf8'));
}

/** Every setting of the server. No setting of the shell reaches it. */
export function serverEnvironment(
  server: ReturnType<typeof serverOf>,
  registration: Registration,
  command: Command,
): Record<string, string | undefined> {
  const database = databaseOf(registration.worktree);
  const state = stateOf(registration.worktree);
  const storage = join(state, 'storage');
  mkdirSync(storage, { recursive: true, mode: 0o700 });
  const origin = originOf(registration, command);
  // The browser scripts of this worktree read the address here.
  writeFileSync(join(state, 'origin'), `${origin}\n`);
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !/^(TIDYNOTEBOOK|NOTESAPP)_/.test(name),
      ),
    ),
    TIDYNOTEBOOK_BREACH_CHECK: 'off',
    TIDYNOTEBOOK_PUSH_SUBJECT: 'mailto:owner@example.com',
    TIDYNOTEBOOK_LOG_LEVEL: 'info',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '8388608',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
    TIDYNOTEBOOK_SHUTDOWN_GRACE_MS: '0',
    ...settingsOf(state),
    TIDYNOTEBOOK_ORIGIN: origin,
    TIDYNOTEBOOK_HOST: '127.0.0.1',
    TIDYNOTEBOOK_PORT: String(
      command === 'dev'
        ? serverPortOf(registration)
        : previewPortOf(registration),
    ),
    TIDYNOTEBOOK_DATABASE_URL: databaseUrl(
      server,
      runtimeRole,
      developmentPasswords.runtime,
      database,
    ),
    TIDYNOTEBOOK_AUTH_DATABASE_URL: databaseUrl(
      server,
      authRole,
      developmentPasswords.identity,
      database,
    ),
    TIDYNOTEBOOK_STORAGE_ROOT: storage,
  };
}
