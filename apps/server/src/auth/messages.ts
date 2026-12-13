/** Every server email, from one content value for both parts (record 0232). */
import { productName, removalNoticeDays } from '@tidynotebook/core';
import { renderEmail, type EmailContent } from './email-template.ts';
import { emailLogoImages } from './email-logo.ts';
import type { MailMessage } from './mail.ts';

/** A time in hours, using whole days where possible. */
export function lifetimeWords(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) {
    const days = hours / 24;
    return days === 1 ? '1 day' : `${String(days)} days`;
  }
  return hours === 1 ? '1 hour' : `${String(hours)} hours`;
}

type MessageInput = {
  readonly to: string;
  readonly origin: string;
  readonly supportUrl?: string | null;
};
type LinkInput = MessageInput & {
  readonly link: string;
  readonly lifetimeHours: number;
};

function utcDate(instant: string | Date, includeYear = true): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(includeYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(instant));
}

function message(
  input: MessageInput,
  subject: string,
  content: EmailContent,
): MailMessage {
  return {
    to: input.to,
    subject,
    inlineImages: emailLogoImages,
    ...renderEmail({ ...input, subject, content }),
  };
}

/** A new invitation, with a sender name only when the sender already has it. */
export function invitationMessage(
  input: LinkInput & { readonly inviterName?: string | null },
): MailMessage {
  const inviter = input.inviterName?.trim() || 'An installation administrator';
  const heading = `You are invited to ${productName}`;
  return message(input, heading, {
    heading,
    preview: 'Create an account on your installation.',
    paragraphs: [
      `${inviter} invited you to create an account. Choose a password to accept.`,
    ],
    action: { label: 'Accept invitation', url: input.link },
    note: `The link expires in ${lifetimeWords(input.lifetimeHours)} and works once. Ignore this email if you do not want an account.`,
  });
}

/** Address verification for an open sign-up. */
export function verificationMessage(input: LinkInput): MailMessage {
  const lifetime =
    input.lifetimeHours === 24
      ? '24 hours'
      : lifetimeWords(input.lifetimeHours);
  return message(input, `Confirm your email for ${productName}`, {
    heading: 'Confirm your email address',
    preview: `Finish creating your account. The link expires in ${lifetime}.`,
    paragraphs: [
      `Someone used this email address to sign up for ${productName}. Confirm the address and choose your password to create the account.`,
    ],
    action: { label: 'Confirm and choose password', url: input.link },
    note: `The link expires in ${lifetime}. If you did not sign up, ignore this email.`,
  });
}

/** A sign-up attempt with an address that already has an account. */
export function signUpAttemptMessage(input: MessageInput): MailMessage {
  return message(input, `A sign-up used your ${productName} email address`, {
    heading: 'You already have an account',
    preview: 'Your existing account did not change.',
    paragraphs: [
      `Someone tried to sign up with this email address. Your existing ${productName} account did not change.`,
    ],
    guidance:
      'To use your account, sign in. If you forgot your password, select Forgot password on the sign-in page.',
    action: { label: 'Sign in', url: `${input.origin}/login` },
    note: 'If you did not try to sign up, ignore this email.',
  });
}

/** A password reset link. */
export function passwordResetMessage(input: LinkInput): MailMessage {
  const lifetime = lifetimeWords(input.lifetimeHours);
  return message(input, `Reset your ${productName} password`, {
    heading: 'Reset your password',
    preview: `The reset link expires in ${lifetime}.`,
    paragraphs: [
      `Someone asked to reset the password for your ${productName} account. Use this link to choose a new password.`,
    ],
    action: { label: 'Reset password', url: input.link },
    note: `The link expires in ${lifetime} and works once. If you did not request a reset, ignore this email. Your password will stay the same.`,
  });
}

/** Confirmation with the time recorded by the password reset callback. */
export function passwordChangedMessage(
  input: MessageInput & { readonly changedAt: string },
): MailMessage {
  const date = utcDate(input.changedAt);
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(new Date(input.changedAt));
  return message(input, `Your ${productName} password changed`, {
    heading: 'Your password changed',
    preview: 'If you did not reset your password, reset it now.',
    paragraphs: [
      `Your ${productName} password changed. All devices were signed out.`,
    ],
    details: [['Changed at', `${date} at ${time} UTC`]],
    guidance: 'If you did not make this change, reset your password now.',
    action: { label: 'Reset password', url: `${input.origin}/forgot-password` },
    note: 'If you made this change, you can ignore this email.',
  });
}

/** An administrator checks mail delivery and both message parts. */
export function testMessage(input: MessageInput): MailMessage {
  return message(input, `${productName} test email`, {
    heading: 'Your test email arrived',
    preview: 'The installation sent this test message.',
    paragraphs: [
      'An administrator requested a test from the mail settings. This message has an HTML version and a plain text version. Check both in your mail app.',
    ],
    note: 'If this message arrived in spam, check the sender address and the SPF, DKIM and DMARC records.',
  });
}

/** A warning that uses the actual scheduled removal instant, in UTC. */
export function removalNoticeMessage(
  input: MessageInput & {
    readonly days: number;
    readonly removalAt: string;
    readonly portal: boolean;
  },
): MailMessage {
  const [, finalReminderDays] = removalNoticeDays;
  const shortDate = utcDate(input.removalAt, false);
  const date = utcDate(input.removalAt);
  const subject =
    input.days <= finalReminderDays
      ? `Final reminder before account deletion on ${shortDate}`
      : `${productName} account deletion on ${shortDate}`;
  const keepAccount = input.portal
    ? 'To keep your account, sign in and start or renew a plan in Billing.'
    : 'To keep your account, ask your installation administrator to unlock it.';
  return message(input, subject, {
    heading: 'Your account is set for deletion',
    preview: input.portal
      ? 'Start or renew a plan, or export your notes before deletion.'
      : 'Ask your administrator to unlock your account, or export your notes.',
    paragraphs: [
      `Your ${productName} account is locked. ${productName} will permanently delete the account and its notes on the date below.`,
    ],
    details: [['Permanent deletion', `${date} (UTC)`]],
    guidance: `${keepAccount} To download your notes, sign in and select Export my notes.`,
    action: {
      label: input.portal
        ? 'Sign in to keep your account'
        : 'Sign in to export your notes',
      url: `${input.origin}/login`,
    },
  });
}

/** A workspace invitation can be used by a member with an existing account. */
export function workspaceInvitationMessage(
  input: LinkInput & {
    readonly workspaceName: string;
    readonly inviterName: string | null;
  },
): MailMessage {
  const inviter = input.inviterName?.trim();
  return message(input, `You have a ${productName} workspace invitation`, {
    heading: 'You are invited to a workspace',
    preview: inviter
      ? `${inviter} invited you to join a workspace.`
      : 'Sign in or create an account to open the invitation.',
    paragraphs: [
      inviter
        ? `${inviter} invited you to join this workspace.`
        : 'A member of this workspace invited you to join.',
    ],
    details: [['Workspace', input.workspaceName]],
    guidance: 'Sign in or create an account with this email address to join.',
    action: { label: 'Open workspace invitation', url: input.link },
    note: `The link expires in ${lifetimeWords(input.lifetimeHours)} and works once. Ignore this email if you do not want to join.`,
  });
}
