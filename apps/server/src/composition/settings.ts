/** The mail transport, the legal documents and the registration policy. */
import { applyEnvironmentPolicy } from '@tidynotebook/core';
import { createMailTransport } from '../auth/mail.ts';
import { createMailPasswordSeal } from '../auth/seal.ts';
import { ConfigError, loadLegalTexts } from '../config.ts';
import {
  createInstallationSettings,
  type InstallationSettings,
} from '../installation-settings.ts';
import type { CompositionContext } from './context.ts';
import type { Stores } from './stores.ts';

/**
 * Builds the decider of the settings that come from the environment or from
 * the application (record 0148).
 *
 * A registration policy that the environment names goes into the row at each
 * start, so the SQL gate of a sign-up, the sign-up and the accounts page read
 * one value, and the decider locks it (record 0206). The configuration
 * refused an open policy with a part missing.
 */
export async function openSettings(
  { config, options }: CompositionContext,
  { identity }: Stores,
): Promise<InstallationSettings> {
  const settings = createInstallationSettings({
    config,
    reader: identity,
    environmentMail:
      options.mail === undefined
        ? createMailTransport(config.mail, config.mailSupportUrl)
        : options.mail,
    environmentTexts: options.legalTexts ?? (await loadLegalTexts(config)),
    passwordSeal: createMailPasswordSeal(config.authSecret),
    ...(options.connectMail === undefined
      ? {}
      : { connect: options.connectMail }),
  });
  if (config.registrationPolicy !== null) {
    const applied = await applyEnvironmentPolicy(
      identity,
      config.registrationPolicy,
      settings.environment,
    );
    if (!applied.ok)
      throw new ConfigError([
        'TIDYNOTEBOOK_REGISTRATION_POLICY: the open policy needs a mail server and both legal documents in the environment.',
      ]);
  }
  return settings;
}
