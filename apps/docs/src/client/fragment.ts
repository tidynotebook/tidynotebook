/**
 * The heading that the fragment of an address names.
 *
 * The renderer gives each heading the `user-content-` namespace, so the
 * heading `not_found` has the identifier `user-content-not_found`. An address
 * from outside the site, such as the `type` of an API problem, names the
 * heading without the namespace. This gives the name without the namespace, or
 * `null` when the fragment is empty or cannot be read.
 */
export function plainFragment(hash: string): string | null {
  let fragment: string;
  try {
    fragment = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return null;
  }
  const name = fragment.replace(/^user-content-/, '');
  return name === '' ? null : name;
}
