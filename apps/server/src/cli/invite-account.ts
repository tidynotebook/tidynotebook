/**
 * The operator invitation command, `pnpm account:invite`.
 *
 * An operator invites one address from a shell, as an administrator does in
 * the application (record 0108). The command makes the same invitation: the
 * link goes by mail when the installation has a mail transport, from the
 * environment or from the settings of the application (record 0148), and the
 * command prints it otherwise. The invited person opens the link, chooses a
 * password, and the account exists. With `--print-link`, the command sends no
 * mail and prints the link also on an installation with mail, so an operator
 * can set up an account whose mailbox the operator cannot read.
 */
import process from 'node:process';
import { adoptLegacyEnvironment, normalizeEmail } from '@tidynotebook/core';
import { openIdentityStore } from '@tidynotebook/storage-server';
import type { ServerConfig } from '../config.ts';
import { loadProtectedEnvironment, loadServerConfig } from '../config.ts';
import { issueInvitation, mailInvitation } from '../auth/invitations.ts';
import {
  createMailTransport,
  mailFailureReason,
  type MailFailureReason,
  type MailTransport,
} from '../auth/mail.ts';
import { createMailPasswordSeal } from '../auth/seal.ts';
import { createInstallationSettings } from '../installation-settings.ts';

/** What the invitation command made. */
export type InviteResult = {
  readonly email: string;
  /** The link, or `null` when it went by mail. */
  readonly link: string | null;
  readonly expiresAt: string;
};

/**
 * A failed invitation mail, named by its kind only. The answer of a mail
 * server can repeat the message, and the message holds the link.
 */
export class InviteMailError extends Error {
  readonly reason: MailFailureReason;

  constructor(reason: MailFailureReason) {
    super(
      `Tidy Notebook: the invitation exists, but its mail failed (${reason}). Check the mail settings.`,
    );
    this.name = 'InviteMailError';
    this.reason = reason;
  }
}

/** Makes one invitation for one address. */
export async function inviteAccount(input: {
  readonly config: ServerConfig;
  readonly email: string;
  /**
   * The mail transport of the environment. The configured one when it is
   * not given. Without one, the settings of the application decide.
   */
  readonly mail?: MailTransport | null;
  /**
   * Sends no mail and answers the link, also when the installation has a
   * mail transport. Only the shell command sets it.
   */
  readonly printLink?: boolean;
  readonly now?: Date;
}): Promise<InviteResult> {
  const email = normalizeEmail(input.email);
  if (email === null)
    throw new Error('Tidy Notebook: pass one sign-in address with --email.');
  const lifetimeHours = input.config.accounts.invitationLifetimeHours;
  const identity = openIdentityStore(input.config.databaseUrl, { poolSize: 1 });
  try {
    const settings = createInstallationSettings({
      config: input.config,
      reader: identity,
      environmentMail:
        input.mail === undefined
          ? // The transport library writes each message, with its link, to
            // standard output when the SMTP URL turns its logger on.
            createMailTransport(
              input.config.mail,
              input.config.mailSupportUrl,
              {
                quiet: true,
              },
            )
          : input.mail,
      environmentTexts: { terms: null, privacy: null },
      passwordSeal: createMailPasswordSeal(input.config.authSecret),
    });
    const transport =
      input.printLink === true ? null : await settings.mailer.current();
    const mailed = transport !== null;
    const issued = issueInvitation({
      origin: input.config.origin,
      email,
      lifetimeHours,
      mailed,
      now: input.now ?? new Date(),
    });
    const stored = await identity.operatorInvite(issued.record);
    if (stored === null)
      throw new Error(
        'Tidy Notebook: an account already signs in with that address.',
      );
    if (transport !== null)
      try {
        await mailInvitation(transport, {
          origin: input.config.origin,
          email,
          link: issued.link,
          lifetimeHours,
        });
      } catch (error) {
        throw new InviteMailError(mailFailureReason(error));
      }
    return {
      email,
      link: mailed ? null : issued.link,
      expiresAt: issued.record.expiresAt,
    };
  } finally {
    await identity.close();
  }
}

/**
 * The arguments of the command. `--print-link` is off by default. Any other
 * option, a value of `--print-link` or a second `--email` stops the command
 * before it makes an invitation, so a misspelled flag never sends mail.
 */
export function readInviteArguments(argv: readonly string[]): {
  readonly email: string;
  readonly printLink: boolean;
} {
  let email: string | null = null;
  let printLink = false;
  const setEmail = (value: string | undefined): void => {
    if (email !== null)
      throw new Error('Tidy Notebook: pass --email only once.');
    if (value === undefined || value === '' || value.startsWith('--'))
      throw new Error(
        'Tidy Notebook: pass --email <address> of the person to invite.',
      );
    email = value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    if (argument === '--email') {
      setEmail(argv[index + 1]);
      index += 1;
    } else if (argument.startsWith('--email=')) {
      setEmail(argument.slice('--email='.length));
    } else if (argument === '--print-link') {
      printLink = true;
    } else {
      // Only the name of the option is repeated, never a value.
      const name = argument.startsWith('--')
        ? (argument.split('=')[0] ?? argument)
        : 'a value';
      throw new Error(
        `Tidy Notebook: the command does not take ${name}. Use --email <address> and, if needed, --print-link.`,
      );
    }
  }
  if (email === null)
    throw new Error(
      'Tidy Notebook: pass --email <address> of the person to invite.',
    );
  return { email, printLink };
}

/** The text that the command writes to standard output. */
export function inviteMessage(result: InviteResult): string {
  return result.link === null
    ? `Tidy Notebook: mailed an invitation to ${result.email}. It expires at ${result.expiresAt}.\n`
    : `Tidy Notebook: invited ${result.email}. Send this link to the person. It expires at ${result.expiresAt}.\n${result.link}\n`;
}

/** The command entry point. */
export async function main(
  argv: readonly string[],
  environment: Readonly<Record<string, string | undefined>> = process.env,
  write: (text: string) => void = (text) => {
    process.stdout.write(text);
  },
): Promise<void> {
  const { email, printLink } = readInviteArguments(argv);
  const config = loadServerConfig(await loadProtectedEnvironment(environment));
  const result = await inviteAccount({ config, email, printLink });
  // The link is the secret of the invitation. It goes to standard output
  // once, for the operator to pass on, and to no log.
  write(inviteMessage(result));
}

if (import.meta.main) {
  adoptLegacyEnvironment(process.env, (line) => process.stderr.write(line));
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Tidy Notebook: the invitation failed.'}\n`,
    );
    process.exitCode = 1;
  }
}
