/**
 * The heading that a bare fragment names.
 *
 * The renderer gives each heading the `user-content-` namespace, so the
 * heading `not_found` has the identifier `user-content-not_found`. An address
 * from outside the site, such as the `type` of an API problem, names the
 * heading without the namespace. This gives the namespaced identifier for
 * such a fragment, or `null` when the fragment is empty or has the namespace.
 */
export function namespacedHeading(hash: string): string | null {
  let fragment: string;
  try {
    fragment = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return null;
  }
  if (fragment === '' || fragment.startsWith('user-content-')) return null;
  return `user-content-${fragment}`;
}
