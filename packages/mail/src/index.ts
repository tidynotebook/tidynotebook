/**
 * The emails of the product: one layout for both parts, the envelope and the
 * options of an SMTP server. A sender supplies the words and the transport.
 */
export {
  automaticHeaders,
  envelopeOf,
  type MailInlineImage,
  type MailMessage,
} from './envelope.ts';
export { emailLogoCids, emailLogoImages } from './logo.ts';
export { emailMessage, utcDate, type EmailInput } from './message.ts';
export { smtpOptions, type SmtpServer } from './smtp.ts';
export {
  emailPalettes,
  emailUrl,
  escapeEmail,
  renderEmail,
  type EmailContent,
} from './template.ts';
