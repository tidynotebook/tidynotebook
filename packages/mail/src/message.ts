import type { MailMessage } from './envelope.ts';
import { emailLogoImages } from './logo.ts';
import { renderEmail, type EmailContent } from './template.ts';

/** Who receives an email, and the installation that sends it. */
export type EmailInput = {
  readonly to: string;
  readonly origin: string;
  readonly supportUrl?: string | null;
};

/** A calendar date in UTC, such as 4 November 2026. */
export function utcDate(instant: string | Date, includeYear = true): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(includeYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(instant));
}

/** One email with the shared layout and both logos. */
export function emailMessage(
  input: EmailInput,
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
