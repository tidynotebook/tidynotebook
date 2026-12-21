/**
 * The operator promotion command, `pnpm account:promote`.
 *
 * An installation keeps one enabled administrator (record 0110), but an
 * administrator can forget a password on an installation with no mail
 * transport, or leave. This command makes the account of one address an
 * enabled administrator again, from a shell.
 */
import process from 'node:process';
import {
  adoptLegacyEnvironment,
  controlsEndedTrial,
  usageMonth,
} from '@tidynotebook/core';
import { createLogger } from '@tidynotebook/logging';
import {
  openIdentityStore,
  type IdentityStoreHandle,
} from '@tidynotebook/storage-server';
import { createAnalytics } from '../analytics/index.ts';
import type { Analytics } from '../analytics/recorder.ts';
import { recordTrialEnded } from '../analytics/trial-end.ts';
import type { ServerConfig } from '../config.ts';
import { loadProtectedEnvironment, loadServerConfig } from '../config.ts';
import { readArgument } from './prompt.ts';

/** The trial facts of the account of one address, or `null`. */
function trialOf(identity: IdentityStoreHandle, email: string) {
  return identity.operator(async (tx) => {
    const accountId = await tx.findAccount(email);
    if (accountId === null) return null;
    return (await tx.account(accountId, usageMonth(new Date())))?.controls;
  });
}

/** The recorder of the configuration. Its log records go to stderr. */
function cliAnalytics(
  config: ServerConfig,
  identity: IdentityStoreHandle,
  switchedOff: boolean,
): Analytics {
  return createAnalytics(config.analytics, {
    allowed: (accountIds, read) =>
      identity.usageAnalyticsAllowedAccounts(accountIds, read),
    logger: createLogger({
      write: (record) => {
        process.stderr.write(`${JSON.stringify(record)}\n`);
      },
    }),
    switchedOff: () => switchedOff,
    appVersion: config.hostedPlanWriterIdentity.buildCommit,
  });
}

/**
 * Makes the account of one address an enabled administrator. A promotion
 * ends an open trial, so it sends `trial.ended` before the command stops.
 */
export async function promoteAccount(input: {
  readonly config: ServerConfig;
  readonly email: string;
  /** A test passes its own recorder. */
  readonly analytics?: Analytics;
}): Promise<string> {
  const identity = openIdentityStore(input.config.databaseUrl, { poolSize: 1 });
  let analytics = input.analytics;
  try {
    analytics ??= cliAnalytics(
      input.config,
      identity,
      (await identity.disabledFeatures()).has('product-analytics'),
    );
    const before = await trialOf(identity, input.email);
    const promoted = await identity.operatorPromote(input.email);
    if (promoted === null)
      throw new Error('Tidy Notebook: no account uses that address.');
    const after = await trialOf(identity, input.email);
    if (
      before !== null &&
      before !== undefined &&
      after !== null &&
      after !== undefined &&
      controlsEndedTrial(before, after)
    )
      recordTrialEnded(analytics, promoted, 'operator');
    return promoted;
  } finally {
    await analytics?.close();
    await identity.close();
  }
}

/** The command entry point. */
export async function main(argv: readonly string[]): Promise<void> {
  const email = readArgument(argv, 'email');
  if (email === null)
    throw new Error('Tidy Notebook: pass --email <address> of the account.');
  const config = loadServerConfig(await loadProtectedEnvironment(process.env));
  await promoteAccount({ config, email });
  process.stdout.write(
    `Tidy Notebook: ${email} is an enabled administrator now\n`,
  );
}

if (import.meta.main) {
  adoptLegacyEnvironment(process.env, (line) => process.stderr.write(line));
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Tidy Notebook: the promotion failed.'}\n`,
    );
    process.exitCode = 1;
  }
}
