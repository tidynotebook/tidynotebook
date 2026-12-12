/**
 * The analytics pseudonym command.
 *
 * Analytics events name an account by its pseudonym, never by its id. An
 * operator who must find the events of one account, for example to answer a
 * support request or a data request, gives the account id and gets the
 * pseudonym that the analytics service shows as the distinct id. The command
 * reads the pseudonym key of the server and does not open the database, so it
 * cannot list accounts or turn a pseudonym back into an account.
 */
import process from 'node:process';
import { adoptLegacyEnvironment } from '@tidynotebook/core';
import { loadProtectedEnvironment, loadServerConfig } from '../config.ts';
import type { AnalyticsConfig } from '../analytics/config.ts';
import { pseudonymOf } from '../analytics/pseudonym.ts';

const accountIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Reads the one account id of the command line. */
export function readPseudonymArguments(argv: readonly string[]): string {
  const [first, ...rest] = argv;
  const value = first?.startsWith('--account=')
    ? first.slice('--account='.length)
    : first === '--account'
      ? rest.shift()
      : undefined;
  if (value === undefined || rest.length > 0)
    throw new Error(
      'Tidy Notebook: give one account id, for example --account 00000000-0000-4000-8000-000000000000.',
    );
  const accountId = value.toLowerCase();
  if (!accountIdPattern.test(accountId))
    throw new Error('Tidy Notebook: the account id is not a UUID.');
  return accountId;
}

/** The pseudonym of one account, or an error when analytics is off. */
export function analyticsPseudonym(
  analytics: AnalyticsConfig,
  accountId: string,
): string {
  if (analytics.sink === 'off')
    throw new Error(
      'Tidy Notebook: product analytics is off on this server, so its events name no account.',
    );
  return pseudonymOf(analytics.idKey, accountId);
}

/** The command entry point. */
export async function main(
  argv: readonly string[],
  environment: Readonly<Record<string, string | undefined>> = process.env,
  write: (text: string) => void = (text) => {
    process.stdout.write(text);
  },
): Promise<void> {
  const accountId = readPseudonymArguments(argv);
  const config = loadServerConfig(await loadProtectedEnvironment(environment));
  write(`${analyticsPseudonym(config.analytics, accountId)}\n`);
}

if (import.meta.main) {
  adoptLegacyEnvironment(process.env, (line) => process.stderr.write(line));
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Tidy Notebook: the pseudonym lookup failed.'}\n`,
    );
    process.exitCode = 1;
  }
}
