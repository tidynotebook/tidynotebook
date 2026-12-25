/**
 * The headings that moved to another page of the guide.
 *
 * A link from outside the guide can still name the old address. The page that
 * held the heading lists its new address, and the client script opens it.
 */
import type { GuidePage } from './guide.ts';

/** One heading that left a page. `to` is empty for the top of the new page. */
export type MovedHeading = {
  readonly page: string;
  readonly from: string;
  readonly file: string;
  readonly to: string;
};

/** Reads a table of old and new headings of one page. */
function moved(
  page: string,
  headings: Readonly<Record<string, string>>,
): readonly MovedHeading[] {
  return Object.entries(headings).map(([from, address]) => {
    const [file = '', to = ''] = address.split('#');
    return { page, from, file, to };
  });
}

export const movedHeadings: readonly MovedHeading[] = [
  ...moved('self-hosting.md', {
    'start-the-server': 'self-hosting.md#install',
    'create-the-first-account': 'self-hosting.md#install',
    configuration: 'configuration.md',
    'the-data-folder': 'self-hosting.md#where-your-data-is',
    'set-up-https': 'domain.md',
    'back-up-and-restore': 'backup-and-restore.md',
    upgrade: 'update.md',
    'move-a-repository-checkout-to-this-layout':
      'other-setups.md#move-from-a-copy-of-the-repository',
    'turn-on-mcp': 'turn-on-mcp.md',
  }),
  ...moved('operations.md', {
    'use-your-own-reverse-proxy':
      'domain.md#do-you-already-have-a-reverse-proxy',
    'behind-an-edge-network': 'other-setups.md#behind-an-edge-network',
    mail: 'email.md',
    'open-sign-up': 'open-sign-up.md',
    'object-storage': 'object-storage.md',
    'account-commands': 'accounts.md#commands-for-the-server',
    'turn-a-feature-off-without-a-restart':
      'operations.md#turn-off-a-feature-quickly',
    'health-and-logs': 'operations.md#is-the-app-healthy',
    metrics: 'operations.md#collect-metrics',
    telemetry: 'operations.md#send-errors-to-sentry',
    'run-without-compose': 'other-setups.md#without-compose',
  }),
  ...moved('backup-and-restore.md', {
    'before-you-start': 'encrypted-backups.md#before-you-start',
    'verify-a-backup': 'encrypted-backups.md#check-a-backup',
    restore: 'encrypted-backups.md#restore',
    'account-recovery': 'accounts.md#help-a-person-who-forgot-the-password',
  }),
  ...moved('accounts.md', {
    'who-can-make-an-account': 'open-sign-up.md',
    mail: 'email.md',
    'legal-documents': 'open-sign-up.md#open-your-server',
    'reports-of-published-links': 'accounts.md#look-at-reports',
    invitations: 'accounts.md#invite-a-person',
    accounts: 'accounts.md#change-or-remove-an-account',
    'your-own-account': 'account.md',
  }),
  ...moved('configuration.md', {
    'where-a-setting-lives': 'configuration.md#how-to-change-a-setting',
    'the-address-of-the-installation': 'configuration.md#address',
    'the-edge-gate': 'configuration.md#edge-network-and-private-port',
    'the-https-proxy': 'configuration.md#address',
    'repository-checkout-installations': 'configuration.md#older-installations',
    'browser-reminders': 'configuration.md#reminders',
    'reminder-services': 'configuration.md#reminders',
    'object-storage': 'configuration.md#images-in-s3',
    'requests-and-limits': 'configuration.md#requests',
    'stopping-the-server': 'configuration.md#stop-the-server',
    'the-setup-code': 'configuration.md#release-and-setup-code',
    'the-operator-api': 'configuration.md#operator-api',
    'limits-of-each-month': 'configuration.md#monthly-limits',
    mail: 'configuration.md#email',
    'product-analytics': 'configuration.md#analytics',
    logs: 'configuration.md#logs-and-errors',
    telemetry: 'configuration.md#logs-and-errors',
    'the-migration': 'configuration.md#settings-for-a-server-without-compose',
    'settings-that-the-compose-file-sets':
      'configuration.md#settings-for-a-server-without-compose',
    'mcp-authorization': 'configuration.md#ai-agents',
  }),
  ...moved('google-sign-in.md', {
    'what-it-does': 'google-sign-in.md#who-can-sign-in',
    'create-the-google-oauth-client':
      'google-sign-in.md#make-a-client-at-google',
    'give-the-client-to-the-server':
      'google-sign-in.md#give-the-client-to-your-server',
    'the-google-account-button':
      'google-sign-in.md#show-the-account-on-the-button',
    'when-a-sign-in-fails': 'google-sign-in.md#if-something-goes-wrong',
  }),
  ...moved('published-images.md', {
    'release-names': 'published-images.md#names',
    'supported-platforms': 'published-images.md#computers-that-work',
  }),
  ...moved('analytics.md', {
    'what-a-person-can-stop': 'analytics.md#how-a-person-can-stop-it',
  }),
  ...moved('tasks.md', {
    'add-a-to-do': 'tasks.md',
    'divide-a-to-do-into-steps': 'tasks.md#divide-a-task-into-steps',
    'make-a-to-do-from-a-note': 'tasks.md#make-a-task-from-a-note',
  }),
  ...moved('troubleshooting.md', {
    'an-invite-does-not-work': 'troubleshooting.md#an-invitation-does-not-work',
  }),
];

/** States each heading that still exists, and each new address that does not. */
export function movedProblems(
  headings: readonly MovedHeading[],
  pages: ReadonlyMap<string, GuidePage>,
): readonly string[] {
  const has = (file: string, name: string): boolean =>
    pages
      .get(file)
      ?.headings.some((heading) => heading.id === `user-content-${name}`) ??
    false;
  return headings.flatMap(({ page, from, file, to }) => [
    ...(pages.has(page) ? [] : [`moved.ts names ${page}, which is no page.`]),
    ...(has(page, from) ? [`${page}#${from} did not move.`] : []),
    ...(pages.has(file) && (to === '' || has(file, to))
      ? []
      : [`${page}#${from} moved to ${file}#${to}, which does not exist.`]),
  ]);
}
