/**
 * The channel tag of a link to the sign-in or the sign-up page, such as `hn`
 * in `/signup?ref=hn`.
 *
 * It stays in the address, so a reload keeps it and the browser stores
 * nothing. Each link between the two pages repeats it, and so do the link of
 * the verification message and the way to sign-in from a page that needs a
 * session. The pages drop a tag that the server would refuse, so a bad link
 * never stops a sign-up.
 */
import { linkRef } from '@tidynotebook/core';
import { queryValue, queryWith } from './address-query.ts';

/** The query member that holds the tag. */
const refParameter = 'ref';

/** The tag of a query, or `null` for none. */
export function signUpRefOf(search: string): string | null {
  return linkRef({
    ref: queryValue(search, refParameter),
    utmSource: queryValue(search, 'utm_source'),
  });
}

/** A path of the application with the tag, or the path alone without one. */
export function withSignUpRef(path: string, ref: string | null): string {
  if (ref === null) return path;
  const route = path.split('?', 1)[0] ?? '';
  return route + queryWith(path.slice(route.length), refParameter, ref);
}
