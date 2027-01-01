import addressparser from 'nodemailer/lib/addressparser';
import { mailSender } from '@tidynotebook/core';

/**
 * Whether the sender of the environment holds an address.
 *
 * The transport library reads more forms than `mailSender`, such as a comment
 * after the address, and a server with such a sender can send its messages. The
 * library alone is not sufficient, because it refuses a name with an `@`, which
 * `envelopeOf` gives to it as a separate value.
 */
export function holdsSenderAddress(from: string): boolean {
  return (
    mailSender(from) !== null ||
    addressparser(from, { flatten: true }).some(({ address }) => address !== '')
  );
}
