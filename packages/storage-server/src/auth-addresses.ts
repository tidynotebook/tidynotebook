/**
 * The identity users whose address has one canonical form.
 *
 * `canonicalEmail` of `@notesapp/core` holds the rule. The stored addresses
 * keep the form that each person wrote, and no column or index holds the
 * canonical form, so this query computes it for the addresses of the
 * domains of one provider only. The query uses the pool of the identity
 * role, which owns the table of the users.
 */
import type pg from 'pg';
import { canonicalDomains, canonicalProviders } from '@notesapp/core';
import { operational } from './workspace-store/errors.ts';

/**
 * The ids of the identity users whose address has the canonical form
 * `canonical`, which `canonicalEmail` made.
 */
export async function canonicalAddressUsers(
  pool: pg.Pool,
  canonical: string,
): Promise<readonly string[]> {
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
    const rows = await pool.query<{ id: string }>(
      `select id from auth_user
       where split_part(email, '@', 2) = any($1::text[])
         and ${mailbox} = $2`,
      [canonicalDomains(domain), canonical.slice(0, at)],
    );
    return rows.rows.map((row) => row.id);
  } catch (error) {
    throw operational(error);
  }
}
