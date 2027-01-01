import { productName } from '@tidynotebook/core';

/** An embedded PNG, referenced by its content ID rather than a remote URL. */
export type MailInlineImage = {
  readonly filename: string;
  readonly cid: string;
  readonly contentType: 'image/png';
  readonly encoding: 'base64';
  readonly contentDisposition: 'inline';
  readonly content: string;
};

/** One message that the server sends. */
export type MailMessage = {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly inlineImages?: readonly MailInlineImage[];
};

/**
 * The headers of every message.
 *
 * Each message is written by a program in answer to an event, so it says so
 * (RFC 3834). A vacation responder then does not answer it, and a mail server
 * of Microsoft does not send an automatic reply either.
 */
export const automaticHeaders: Readonly<Record<string, string>> = {
  'Auto-Submitted': 'auto-generated',
  'X-Auto-Response-Suppress': 'All',
};

/** A sender as the transport library reads it. */
export type MailSender =
  string | { readonly name: string; readonly address: string };

/**
 * The name and the address of a sender as two values. In one text, the
 * library gives a meaning to some signs of the name: it refuses a name with
 * an `@`, and it drops the words in parentheses.
 */
function senderOf(from: string): MailSender {
  const parts = /^\s*(?:"([^"\\]*)"|([^<>"]*?))\s*<([^<>\s]+)>\s*$/.exec(from);
  const address = parts?.[3];
  if (address === undefined) return from;
  const name = (parts?.[1] ?? parts?.[2] ?? '').trim();
  return name === '' ? address : { name, address };
}

/** What the transport library receives for one message. */
export function envelopeOf(
  from: string,
  message: MailMessage,
): {
  readonly from: MailSender;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly attachments?: MailInlineImage[];
} {
  return {
    from: senderOf(from.replace(/^tidy notebook (?=<)/, `${productName} `)),
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
    headers: automaticHeaders,
    ...(message.inlineImages
      ? { attachments: message.inlineImages.map((image) => ({ ...image })) }
      : {}),
  };
}
