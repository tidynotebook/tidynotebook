/**
 * The operator command that turns a feature off while the server runs, and
 * that removes the switch again. With no argument it lists each feature. The
 * container runs it as `/app/entrypoint.sh features`.
 */
import process from 'node:process';
import {
  adoptLegacyEnvironment,
  featureSwitches,
  type DisabledFeatures,
  type FeatureSwitch,
} from '@tidynotebook/core';
import { createLogger } from '@tidynotebook/logging';
import { openIdentityStore } from '@tidynotebook/storage-server';
import { loadProtectedEnvironment, loadServerConfig } from '../config.ts';
import { featureSwitchReadMs, permittedFeatures } from '../feature-switches.ts';

const usage = `Tidy Notebook: give no argument to list the features, or:
  off <feature> --reason <text>     turns the feature off
  restore <feature> --reason <text> removes the switch, so the environment decides
Features: ${featureSwitches.join(', ')}.`;

export type SwitchChange = {
  readonly feature: FeatureSwitch;
  readonly off: boolean;
  readonly reason: string;
};

/** Reads one change, or `null` for the list. */
export function readSwitchArguments(
  argv: readonly string[],
): SwitchChange | null {
  if (argv.length === 0) return null;
  const [action, name, flag, text, ...rest] = argv;
  const feature = featureSwitches.find((known) => known === name);
  const reason = text?.trim() ?? '';
  if (
    (action !== 'off' && action !== 'restore') ||
    feature === undefined ||
    flag !== '--reason' ||
    !/^\P{Cc}{1,200}$/u.test(reason) ||
    rest.length > 0
  )
    throw new Error(usage);
  return { feature, off: action === 'off', reason };
}

/** The state of each feature, with what decides it. */
export function featureTable(
  permitted: Readonly<Record<FeatureSwitch, boolean>>,
  disabled: DisabledFeatures,
): string {
  const rows = featureSwitches.map((feature) => {
    const entry = disabled.get(feature);
    return [
      feature,
      permitted[feature] ? 'on' : 'off',
      entry === undefined ? '-' : 'off',
      permitted[feature] && entry === undefined ? 'on' : 'off',
      entry === undefined ? '' : `${entry.at.toISOString()} ${entry.reason}`,
    ];
  });
  return [['FEATURE', 'ENVIRONMENT', 'SWITCH', 'RESULT', 'REASON'], ...rows]
    .map((row) =>
      row
        .map((cell, index) => cell.padEnd([19, 13, 8, 8][index] ?? 0))
        .join('')
        .trimEnd(),
    )
    .join('\n');
}

/** The command entry point. */
export async function main(argv: readonly string[]): Promise<void> {
  const change = readSwitchArguments(argv);
  const config = loadServerConfig(await loadProtectedEnvironment(process.env));
  const identity = openIdentityStore(config.databaseUrl, { poolSize: 1 });
  try {
    if (change !== null) {
      await identity.operatorSwitchFeature(
        change.feature,
        change.off ? change.reason : null,
      );
      createLogger({
        write: (record) => {
          process.stderr.write(`${JSON.stringify(record)}\n`);
        },
      }).emit('feature.switched', {
        feature: change.feature,
        switch: change.off ? 'off' : 'removed',
        reason: change.reason,
      });
    }
    const permitted = permittedFeatures(
      config,
      await identity.registrationPolicy(),
    );
    process.stdout.write(
      `${featureTable(permitted, await identity.disabledFeatures())}\n`,
    );
    if (change !== null)
      process.stdout.write(
        `Each server process reads the switches every ${String(featureSwitchReadMs / 1000)} seconds.\n`,
      );
  } finally {
    await identity.close();
  }
}

if (import.meta.main) {
  adoptLegacyEnvironment(process.env, (line) => process.stderr.write(line));
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Tidy Notebook: the switch failed.'}\n`,
    );
    process.exitCode = 1;
  }
}
