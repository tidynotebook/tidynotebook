/**
 * The canonical form of an email address.
 *
 * Some mail providers deliver mail for many spellings of one address to one
 * mailbox. A person can then make many accounts with one mailbox, for example
 * to get a new trial each time. The canonical form names the mailbox: two
 * addresses with one canonical form reach one person.
 *
 * The form is the stored form of `normalizeEmail` (trimmed, lower case), with
 * the rules of the providers below. Every other domain keeps the stored form,
 * because a dot or a `+` can be significant there.
 *
 * - Gmail (`gmail.com`, `googlemail.com`): the dots and the `+` tag of the
 *   local part go, and the domain is `gmail.com`.
 * - Outlook (`outlook.com`, `hotmail.com`, `live.com`, `msn.com`), iCloud
 *   (`icloud.com`, `me.com`, `mac.com`), Fastmail (`fastmail.com`) and Proton
 *   (`proton.me`, `protonmail.com`, `pm.me`): the `+` tag goes.
 *
 * The canonical form is only for a comparison. An account keeps the address
 * that the person wrote, and it signs in with that address.
 */
import { normalizeEmail } from './registration.ts';

/** How one provider spells its addresses. */
type ProviderRule = {
  /** The domain of the canonical form. */
  readonly domain: string;
  /** Whether the provider ignores the dots of the local part. */
  readonly ignoresDots: boolean;
};

const gmail: ProviderRule = { domain: 'gmail.com', ignoresDots: true };

/** The domains whose provider ignores a `+` tag, and how each one reads. */
export const canonicalProviders: Readonly<Record<string, ProviderRule>> = {
  'gmail.com': gmail,
  'googlemail.com': gmail,
  ...Object.fromEntries(
    [
      'outlook.com',
      'hotmail.com',
      'live.com',
      'msn.com',
      'icloud.com',
      'me.com',
      'mac.com',
      'fastmail.com',
      'proton.me',
      'protonmail.com',
      'pm.me',
    ].map((domain) => [domain, { domain, ignoresDots: false }]),
  ),
};

/**
 * The domains that share one canonical domain with `domain`, `domain` first.
 * A lookup of the stored addresses reads only these domains.
 */
export function canonicalDomains(domain: string): readonly string[] {
  const rule = canonicalProviders[domain];
  if (rule === undefined) return [domain];
  return [
    domain,
    ...Object.entries(canonicalProviders)
      .filter(([name, other]) => name !== domain && other === rule)
      .map(([name]) => name),
  ];
}

/** The canonical form of an address, or `null` when it is not an address. */
export function canonicalEmail(value: string): string | null {
  const email = normalizeEmail(value);
  if (email === null) return null;
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const rule = canonicalProviders[domain];
  if (rule === undefined) return email;
  const untagged = local.split('+')[0] ?? '';
  const mailbox = rule.ignoresDots ? untagged.replaceAll('.', '') : untagged;
  // An address such as `+tag@gmail.com` names no mailbox, so it keeps its
  // stored form and matches only itself.
  if (mailbox === '') return email;
  return `${mailbox}@${rule.domain}`;
}
