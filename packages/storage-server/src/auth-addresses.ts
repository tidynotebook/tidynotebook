/**
 * The identity users whose address has one canonical form.
 *
 * `canonicalEmail` of `@tidynotebook/core` holds the rule. The stored addresses
 * keep the form that each person wrote, and no column or index holds the
 * canonical form, so this query computes it for the addresses of the
 * domains of one provider only. The query uses the pool of the identity
 * role, which owns the table of the users.
 */
import type pg from 'pg';
import { canonicalDomains, canonicalProviders } from '@tidynotebook/core';
import { operational } from './workspace-store/errors.ts';

/** One identity user and the address that it signs in with. */
export type AddressUser = { readonly id: string; readonly email: string };

/**
 * The identity users whose address has the canonical form `canonical`,
 * which `canonicalEmail` made.
 */
export async function canonicalAddressUsers(
  pool: pg.Pool,
  canonical: string,
): Promise<readonly AddressUser[]> {
  const at = canonical.lastIndexOf('@');
  const domain = canonical.slice(at + 1);
  const rule = canonicalProviders[domain];
  // The address of another domain is its own canonical form.
  const mailbox =
    rule === undefined
      ? `split_part(email, '@', 1)`
      : rule.ignoresDots
        ? `replace(split_part(split_part(email, '@', 1), '+', 1), '.', '')`
        : `split_part(split_part(email, '@', 1), '+', 1)`;
  try {
    const rows = await pool.query<{ id: string; email: string }>(
      `select id, email from auth_user
       where split_part(email, '@', 2) = any($1::text[])
         and ${mailbox} = $2`,
      [canonicalDomains(domain), canonical.slice(0, at)],
    );
    return rows.rows.map((row) => ({ id: row.id, email: row.email }));
  } catch (error) {
    throw operational(error);
  }
}
