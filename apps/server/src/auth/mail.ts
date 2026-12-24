/**
 * The mail transport of the server.
 *
 * The transport comes from `TIDYNOTEBOOK_SMTP_URL`, or from the settings that an
 * administrator sets in the application. `installation-settings.ts` decides
 * which one applies, and every sender reads a `Mailer`, which asks that decider
 * at each message. An installation with neither has no transport: recovery by
 * email is then disabled and the documented path is the operator command `pnpm
 * account:recover`.
 *
 * This module never writes an address, a subject, a password or a token to a
 * log. `messages.ts` writes the words of every message.
 */
import { createTransport } from 'nodemailer';
import { envelopeOf, smtpOptions, type MailMessage } from '@tidynotebook/mail';
import type { MailConfig, MailFields } from '../config.ts';

/**
 * The claim of a message on the mail quota. A `recovery` message can use the
 * part of the quota that every other message must leave.
 */
export type MailPriority = 'normal' | 'recovery';

/** Sends one message. */
export type MailTransport = {
  /** The optional support address supplied by the installation. */
  readonly supportUrl?: string | null;
  send(message: MailMessage, priority?: MailPriority): Promise<void>;
};

/**
 * The transport that applies at the moment of a message.
 *
 * `available` answers whether a message can go now. `send` throws
 * `MailUnavailableError` when none can, so a caller that must not drop a
 * message learns it.
 */
export type Mailer = MailTransport & {
  available(): Promise<boolean>;
  /**
   * The transport that applies now, or `null`. An operation that decides
   * whether a message goes and then sends it takes the transport once, so a
   * change of the settings in between cannot split the two.
   */
  current(): Promise<MailTransport | null>;
};

/** The failure of a message when the installation has no transport. */
export class MailUnavailableError extends Error {
  constructor() {
    super('Tidy Notebook: the installation has no mail transport.');
    this.name = 'MailUnavailableError';
  }
}

/** The failure of a message that the mail quota of this server refuses. */
export class MailQuotaError extends Error {
  constructor() {
    super('Tidy Notebook: the mail quota is used.');
    this.name = 'MailQuotaError';
  }
}

/** The mailer of a process with no transport, such as an operator command. */
export const noMailer: Mailer = {
  available: () => Promise.resolve(false),
  current: () => Promise.resolve(null),
  send: () => Promise.reject(new MailUnavailableError()),
};

/**
 * The mail settings of the application, with the password opened. The
 * fields of the environment have the same shape.
 */
export type ApplicationMail = MailFields;

/** Builds the transport of the mail settings of the application. */
export function connectMailTransport(mail: ApplicationMail): MailTransport {
  const transport = createTransport(smtpOptions(mail));
  return {
    async send(message: MailMessage): Promise<void> {
      await transport.sendMail({ ...envelopeOf(mail.sender, message) });
    },
  };
}

/** The kind of a failed message, which an administrator can act on. */
export type MailFailureReason =
  | 'unavailable'
  | 'connection'
  | 'authentication'
  | 'security'
  | 'sender'
  | 'quota'
  | 'other';

/** Reads a member of an unknown error value. */
function errorMember(error: unknown, key: string): unknown {
  if (error === null || typeof error !== 'object') return undefined;
  return Object.fromEntries(Object.entries(error))[key];
}

// Resend documents these sentences for its API: "You have exceeded your daily
// email sending quota." and "Too many requests." It documents no answer of its
// SMTP server, so the words decide and not a reply code.
const sendingLimit =
  /\b(?:sending (?:quota|limit)|(?:daily|monthly)[\w\s]* (?:quota|limit)|(?:quota|rate limit|limit)[\w\s]* exceeded|too many (?:requests|messages|emails))\b/i;
// The mailbox of the recipient is full (RFC 3463, X.2.2). That is no limit of
// this sender.
const fullMailbox = /\b[45]\.2\.2\b|mailbox/i;

/**
 * The kind of one failure of the transport library.
 *
 * The answer of a mail server can name an address or a host, so only the
 * kind leaves this function.
 */
export function mailFailureReason(error: unknown): MailFailureReason {
  if (error instanceof MailUnavailableError) return 'unavailable';
  if (error instanceof MailQuotaError) return 'quota';
  const code = errorMember(error, 'code');
  const responseCode = errorMember(error, 'responseCode');
  // The message of an `Error` is an own property that is not enumerable, so
  // it is read directly. It reaches only the test below, never an answer.
  const message =
    error instanceof Error ? error.message : errorMember(error, 'message');
  // The name of a Resend error holds underscores, such as daily_quota_exceeded.
  const text = typeof message === 'string' ? message.replaceAll('_', ' ') : '';
  if (sendingLimit.test(text) && !fullMailbox.test(text)) return 'quota';
  if (code === 'EAUTH' || responseCode === 535) return 'authentication';
  if (code === 'ETLS' || /ssl|tls|certificate|wrong version/i.test(text))
    return 'security';
  if (code === 'EENVELOPE' || responseCode === 550 || responseCode === 553)
    return 'sender';
  if (
    code === 'ECONNECTION' ||
    code === 'ETIMEDOUT' ||
    code === 'EDNS' ||
    code === 'ESOCKET' ||
    code === 'ECONNREFUSED'
  )
    return 'connection';
  return 'other';
}

// The options of an SMTP URL that make the transport library write the
// conversation, with each message body, to standard output.
const smtpLogOptions = ['logger', 'debug', 'transactionLog'] as const;

/**
 * The SMTP URL without its logging options. The library lets an option of
 * the URL win over an option of the code, so the URL itself loses them.
 */
export function quietSmtpUrl(smtpUrl: string): string {
  const url = new URL(smtpUrl);
  for (const option of smtpLogOptions) url.searchParams.delete(option);
  return url.href;
}

/**
 * Builds the transport that the environment names, or `null` when it names
 * none. The fields build the transport of the application settings, and the
 * URL keeps the meaning that the transport library gives it.
 *
 * A test supplies its own transport instead, so no integration check needs a
 * mail server.
 */
export function createMailTransport(
  mail: MailConfig | null,
  supportUrl: string | null = null,
  options: { readonly quiet?: boolean } = {},
): MailTransport | null {
  if (mail === null) return null;
  if (mail.kind === 'fields') {
    const transport = connectMailTransport(mail.fields);
    return { supportUrl, send: (message) => transport.send(message) };
  }
  const transport = createTransport(
    options.quiet === true ? quietSmtpUrl(mail.smtpUrl) : mail.smtpUrl,
  );
  return {
    supportUrl,
    async send(message: MailMessage): Promise<void> {
      await transport.sendMail({ ...envelopeOf(mail.from, message) });
    },
  };
}

/** The messages that each address can still get. */
export type AddressBudget = {
  /** Takes one message, and answers `null` when the budget is used. */
  take(address: string): Promise<{
    /** Returns the message to the budget, because it did not go. */
    giveBack(): Promise<void>;
  } | null>;
};

/** One message that already counts against the budget of its address. */
export type ReservedMessage = {
  readonly send: MailTransport['send'];
  /** Returns the message to the budget, because nobody sends it. */
  readonly giveBack: () => Promise<void>;
};

/** A mailer that holds a budget for each address. */
export type BudgetedMailer = Mailer & {
  /**
   * Takes one message of an address before the caller writes it, or answers
   * `null` when the budget is used. A caller that changes data for a message
   * asks first, so it changes nothing for a message that does not go.
   */
  readonly reserve: (address: string) => Promise<ReservedMessage | null>;
};

/**
 * A transport that sends a message only while its address has budget left.
 *
 * A person with no session can cause a message to any address: a sign-up, a
 * repeated sign-up and a password reset. Each of those goes through this one
 * transport, so no sender can skip the budget. A message over the budget is
 * dropped in silence, because the answer to the person who caused it must
 * stay the same whatever the address is. A message that the mail service
 * refuses goes back to the budget, so a person who tries again sees the
 * refusal and not the silence.
 */
export function budgetedTransport(
  mailer: Mailer,
  budget: AddressBudget,
  dropped: () => void = () => {},
): BudgetedMailer {
  const reserveOn = async (
    transport: MailTransport,
    address: string,
  ): Promise<ReservedMessage | null> => {
    const taken = await budget.take(address);
    if (taken === null) {
      dropped();
      return null;
    }
    // The failure that returns the message is the news, so a failure of the
    // return does not hide it.
    const giveBack = () => taken.giveBack().catch(() => undefined);
    return {
      giveBack,
      send: async (message, priority) => {
        try {
          await transport.send(message, priority);
        } catch (error) {
          await giveBack();
          throw error;
        }
      },
    };
  };
  /** One transport under the budget of each address. */
  const budgeted = (transport: MailTransport): MailTransport => ({
    supportUrl: transport.supportUrl ?? null,
    async send(message: MailMessage, priority?: MailPriority): Promise<void> {
      const reserved = await reserveOn(transport, message.to);
      await reserved?.send(message, priority);
    },
  });
  return {
    supportUrl: mailer.supportUrl ?? null,
    available: () => mailer.available(),
    async current(): Promise<MailTransport | null> {
      const transport = await mailer.current();
      return transport === null ? null : budgeted(transport);
    },
    send: (message, priority) => budgeted(mailer).send(message, priority),
    reserve: (address) => reserveOn(mailer, address),
  };
}
