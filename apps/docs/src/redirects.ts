/**
 * The addresses of the pages that left the site, and the rules for the static host.
 *
 * A link, a bookmark and a search result keep the address of a page after the page
 * is gone. So each name in `servedPages` is a page of the site, or `movedPages` gives
 * the page that now holds its content. The build stops when neither is true.
 *
 * The host reads the rules from `_redirects` and `_headers` at the root of the site.
 * Cloudflare defines both formats.
 */
import { indexFile, slugOf, type GuidePage } from './guide.ts';
import { markdownHref, pageHref } from './links.ts';
import { absoluteAddress, type SiteSettings } from './site.ts';

/**
 * Every page that the site serves or served, without the home page. Add the name of
 * a new page, and never remove a name.
 */
export const servedPages: readonly string[] = [
  'account.md',
  'accounts.md',
  'analytics.md',
  'api.md',
  'api-reference.md',
  'api-reference-accounts.md',
  'api-reference-administration.md',
  'api-reference-auth.md',
  'api-reference-files.md',
  'api-reference-legal.md',
  'api-reference-mcp.md',
  'api-reference-operator.md',
  'api-reference-published.md',
  'api-reference-publishing.md',
  'api-reference-service.md',
  'api-reference-tasks.md',
  'api-reference-workspaces.md',
  'api-schemas.md',
  'appearance-and-shortcuts.md',
  'backup-and-restore.md',
  'configuration.md',
  'custom-themes.md',
  'daily-notes.md',
  'domain.md',
  'email.md',
  'encrypted-backups.md',
  'export.md',
  'getting-started.md',
  'google-sign-in.md',
  'joining.md',
  'markdown.md',
  'mcp.md',
  'mcp-tools.md',
  'notes-and-folders.md',
  'object-storage.md',
  'offline.md',
  'open-sign-up.md',
  'operations.md',
  'operator.md',
  'other-setups.md',
  'privacy.md',
  'problems.md',
  'published-images.md',
  'published-links.md',
  'quickstart.md',
  'reminders.md',
  'saving-and-history.md',
  'search.md',
  'security-model.md',
  'self-hosting.md',
  'settings.md',
  'spelling.md',
  'tasks.md',
  'templates.md',
  'trash.md',
  'troubleshooting.md',
  'turn-on-mcp.md',
  'update.md',
  'upgrade.md',
  'which-version.md',
  'workspaces.md',
];

/** The new address of each page that left the site, with an optional heading. */
export const movedPages: Readonly<Record<string, string>> = {
  'custom-themes.md': 'appearance-and-shortcuts.md#make-your-own-theme',
  'joining.md': 'getting-started.md',
  'offline.md': 'saving-and-history.md#work-without-a-connection',
  'operator.md': 'published-images.md',
  'quickstart.md': 'self-hosting.md',
  'security-model.md': 'privacy.md',
  'spelling.md': 'appearance-and-shortcuts.md#check-your-spelling',
  'templates.md': 'daily-notes.md#reuse-text-with-a-template',
  'trash.md': 'notes-and-folders.md#delete-a-note-or-get-it-back',
  'upgrade.md': 'update.md',
  'which-version.md': 'published-images.md',
};

/** The file and the heading of a new address. */
function target(address: string): { file: string; heading: string } {
  const [file = '', heading = ''] = address.split('#');
  return { file, heading };
}

/** States each page with no address, and each new address that does not exist. */
export function redirectProblems(
  served: readonly string[],
  moved: Readonly<Record<string, string>>,
  pages: ReadonlyMap<string, GuidePage>,
): readonly string[] {
  const names = new Set(served);
  return [
    ...[...pages.keys()]
      .filter((file) => file !== indexFile && !names.has(file))
      .map((file) => `redirects.ts does not list ${file} in servedPages.`),
    ...served
      .filter((file) => !pages.has(file) && !Object.hasOwn(moved, file))
      .map(
        (file) =>
          `${file} left the site. Give its new address in movedPages of redirects.ts.`,
      ),
    ...Object.entries(moved).flatMap(([from, address]) => {
      const { file, heading } = target(address);
      const page = pages.get(file);
      const exists =
        page !== undefined &&
        (heading === '' ||
          page.headings.some(({ id }) => id === `user-content-${heading}`));
      return [
        ...(names.has(from)
          ? []
          : [`redirects.ts does not list ${from} in servedPages.`]),
        ...(pages.has(from) ? [`${from} did not leave the site.`] : []),
        ...(exists
          ? []
          : [`${from} moved to ${address}, which does not exist.`]),
      ];
    }),
  ];
}

/** The `_redirects` file: the page and the Markdown copy of each moved page. */
export function redirectsFile(
  settings: SiteSettings,
  moved: Readonly<Record<string, string>>,
): string {
  return Object.entries(moved)
    .flatMap(([from, address]) => {
      const { file, heading } = target(address);
      const old = slugOf(from);
      const slug = slugOf(file);
      const fragment = heading === '' ? '' : `#user-content-${heading}`;
      const page = pageHref(settings, slug, fragment);
      return [
        `${settings.base}${old} ${page} 301\n`,
        `${pageHref(settings, old)} ${page} 301\n`,
        `${markdownHref(settings, old)} ${markdownHref(settings, slug)} 301\n`,
      ];
    })
    .join('');
}

/**
 * The `_headers` file, or `null` when the origin is not known. It names the page as
 * the canonical address of its Markdown copy, so a search engine does not take the
 * two for different pages.
 */
export function headersFile(settings: SiteSettings): string | null {
  if (settings.origin === null) return null;
  const canonical = (slug: string): string =>
    `  Link: <${absoluteAddress(settings, pageHref(settings, slug))}>; rel="canonical"\n`;
  return [
    `${markdownHref(settings, ':page')}\n${canonical(':page')}`,
    `${markdownHref(settings, '')}\n  ! Link\n${canonical('')}`,
  ].join('\n');
}
