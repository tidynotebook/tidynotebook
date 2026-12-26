/**
 * The product analytics event catalog: the one list of every event, its
 * feature, its priority, its source and its properties.
 *
 * A name has the form `object.action`. A change of the meaning of an event
 * takes a new name, so a report never mixes two meanings. Increase
 * `analyticsCatalogVersion` when an entry changes.
 */
import { countBuckets, sizeBuckets } from './buckets.ts';
import type { EventSpec, PropertiesOf } from './model.ts';

export const analyticsCatalogVersion = 3;

const paidPlans = { kind: 'enum', values: ['standard', 'pro'] } as const;
const intervals = { kind: 'enum', values: ['month', 'year'] } as const;
const seats = { kind: 'integer', min: 1, max: 10_000 } as const;
const clients = { kind: 'enum', values: ['web', 'mcp', 'api'] } as const;
const counts = { kind: 'enum', values: countBuckets } as const;
const flag = { kind: 'boolean' } as const;
/** The roles that an invitation gives, as in `WorkspaceInviteRole`. */
const inviteRoles = {
  kind: 'enum',
  values: ['admin', 'editor', 'viewer'],
} as const;

/**
 * The tools of the MCP server, with the retired ones that an old client can
 * still call. A new tool reports `other` until it is added.
 */
export const analyticsToolNames = [
  'list_workspaces',
  'list_notes',
  'search_notes',
  'list_tags',
  'read_note',
  'read_notes',
  'create_note',
  'edit_note',
  'append_to_note',
  'patch_note',
  'move_note',
  'move_note_to_trash',
  'delete_note',
  'list_backlinks',
  'list_changes',
  'list_note_history',
  'publish_note',
  'list_published_links',
  'revoke_published_link',
  'list_tasks',
  'create_task',
  'update_task',
  'complete_task',
  'delete_task',
  'other',
] as const;

export const analyticsCatalog = {
  'site.visited': {
    feature: 'account',
    priority: 'p0',
    source: 'site',
    owner: 'site',
    description:
      'A browser arrived on the public site from a link with a tag. The event names no person, so it counts visits and not people.',
    properties: { ref: { kind: 'tag' } },
  },
  'account.signed_up': {
    feature: 'account',
    priority: 'p0',
    source: 'server',
    owner: 'core',
    description:
      'A new account was made: an open sign-up proved its address, an invited person registered, or a person signed up with Google. `ref` is the tag of the link that brought the person.',
    properties: {
      method: { kind: 'enum', values: ['open', 'invitation', 'google'] },
      ref: { kind: 'tag' },
    },
  },
  'trial.started': {
    feature: 'billing',
    priority: 'p0',
    source: 'server',
    owner: 'core',
    description: 'A new account started a timed trial.',
    properties: {},
  },
  'trial.ended': {
    feature: 'billing',
    priority: 'p0',
    source: 'server',
    owner: 'core',
    description:
      'A timed trial ended. `converted` is true only when a billing write ended it and the account stays active.',
    properties: {
      converted: flag,
      cause: {
        kind: 'enum',
        values: ['expired', 'billing', 'operator', 'administrator'],
      },
    },
  },
  'subscription.started': {
    feature: 'billing',
    priority: 'p0',
    source: 'billing',
    owner: 'billing',
    description: 'A paid subscription became active for the first time.',
    properties: { plan: paidPlans, interval: intervals, seats },
  },
  'subscription.renewed': {
    feature: 'billing',
    priority: 'p0',
    source: 'billing',
    owner: 'billing',
    description: 'A recurring payment of a subscription completed.',
    properties: { plan: paidPlans, interval: intervals, seats },
  },
  'subscription.plan_changed': {
    feature: 'billing',
    priority: 'p0',
    source: 'billing',
    owner: 'billing',
    description: 'A subscription changed its plan, interval or seats.',
    properties: {
      from_plan: paidPlans,
      to_plan: paidPlans,
      interval: intervals,
      seats,
    },
  },
  'subscription.cancel_scheduled': {
    feature: 'billing',
    priority: 'p0',
    source: 'billing',
    owner: 'billing',
    description: 'The billing owner scheduled a cancellation.',
    properties: { plan: paidPlans },
  },
  'subscription.ended': {
    feature: 'billing',
    priority: 'p0',
    source: 'billing',
    owner: 'billing',
    description: 'A subscription stopped covering its accounts.',
    properties: {
      plan: paidPlans,
      cause: { kind: 'enum', values: ['canceled', 'payment_failed', 'other'] },
    },
  },
  'subscription.payment_failed': {
    feature: 'billing',
    priority: 'p0',
    source: 'billing',
    owner: 'billing',
    description: 'A payment of a subscription failed.',
    properties: { plan: paidPlans },
  },
  'checkout.opened': {
    feature: 'billing',
    priority: 'p1',
    source: 'billing',
    owner: 'billing',
    description:
      'The billing service opened a checkout for a person. Billing does not send it when the browser sends Do Not Track or Global Privacy Control.',
    properties: { plan: paidPlans, interval: intervals },
  },
  'account.active': {
    feature: 'account',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description:
      'The first authenticated request of an account on one UTC day. DAU and MAU count this event.',
    properties: { client: clients },
  },
  'account.signed_in': {
    feature: 'account',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description: 'A person signed in.',
    properties: {},
  },
  'note.created': {
    feature: 'notes',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description:
      'A person made a note. The welcome note of a new workspace does not count.',
    properties: {
      origin: { kind: 'enum', values: ['editor', 'mcp', 'api'] },
    },
  },
  'note.trashed': {
    feature: 'notes',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description: 'A person moved a note to Trash.',
    properties: { client: clients },
  },
  'task.created': {
    feature: 'tasks',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description: 'A person made a task.',
    properties: { client: clients, has_due: flag, has_assignee: flag },
  },
  'task.completed': {
    feature: 'tasks',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description: 'A person completed a task.',
    properties: { client: clients },
  },
  'workspace.created': {
    feature: 'workspaces',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description: 'A person made a workspace.',
    properties: {},
  },
  'workspace.member_invited': {
    feature: 'workspaces',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description: 'A person invited someone to a workspace.',
    properties: { role: inviteRoles },
  },
  'workspace.member_joined': {
    feature: 'workspaces',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description: 'A person joined a workspace.',
    properties: { role: inviteRoles },
  },
  'note.published': {
    feature: 'publishing',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description: 'A person published a note as a link.',
    properties: { client: clients, password: flag },
  },
  'assistant.connected': {
    feature: 'assistants',
    priority: 'p1',
    source: 'server',
    owner: 'core',
    description: 'A person connected an assistant app.',
    properties: {
      provider: { kind: 'enum', values: ['claude', 'chatgpt', 'other'] },
    },
  },
  'note.edited': {
    feature: 'notes',
    priority: 'p2',
    source: 'server',
    owner: 'core',
    description:
      'A person changed a note. At most one event per note each hour.',
    properties: { client: clients },
  },
  'assistant.tool_called': {
    feature: 'assistants',
    priority: 'p2',
    source: 'server',
    owner: 'core',
    description: 'A connected assistant called an MCP tool.',
    properties: {
      tool: { kind: 'enum', values: analyticsToolNames },
      outcome: { kind: 'enum', values: ['ok', 'refused', 'failed'] },
    },
  },
  'search.performed': {
    feature: 'search',
    priority: 'p2',
    source: 'client',
    owner: 'web',
    description: 'A person searched the notes. The query is never sent.',
    properties: { results: counts },
  },
  'daily_note.opened': {
    feature: 'daily_notes',
    priority: 'p2',
    source: 'client',
    owner: 'web',
    description: 'A person opened a daily note.',
    properties: {},
  },
  'template.applied': {
    feature: 'templates',
    priority: 'p2',
    source: 'client',
    owner: 'web',
    description: 'A person made a note from a template.',
    properties: {},
  },
  'history.restored': {
    feature: 'history',
    priority: 'p2',
    source: 'server',
    owner: 'core',
    description: 'A person restored an earlier version of a note.',
    properties: {},
  },
  'export.started': {
    feature: 'export_import',
    priority: 'p2',
    source: 'server',
    owner: 'core',
    description: 'A person started an export.',
    properties: {
      scope: { kind: 'enum', values: ['note', 'workspace'] },
    },
  },
  'import.completed': {
    feature: 'export_import',
    priority: 'p2',
    source: 'server',
    owner: 'core',
    description: 'An import completed.',
    properties: { notes: counts },
  },
  'attachment.uploaded': {
    feature: 'attachments',
    priority: 'p2',
    source: 'server',
    owner: 'core',
    description: 'A person uploaded a file into a note.',
    properties: {
      kind: { kind: 'enum', values: ['image', 'pdf', 'other'] },
      size: { kind: 'enum', values: sizeBuckets },
    },
  },
  'reminder.scheduled': {
    feature: 'reminders',
    priority: 'p2',
    source: 'server',
    owner: 'core',
    description: 'A person set a reminder on a task.',
    properties: {},
  },
  'api_key.created': {
    feature: 'api',
    priority: 'p2',
    source: 'server',
    owner: 'core',
    description: 'A person made an API key.',
    properties: {},
  },
  'settings.changed': {
    feature: 'settings',
    priority: 'p3',
    source: 'client',
    owner: 'web',
    description: 'A person changed a setting.',
    properties: {
      setting: {
        kind: 'enum',
        values: [
          'appearance',
          'theme_family',
          'spell_check',
          'daily_notes',
          'templates',
          'notifications',
          'analytics',
          'other',
        ],
      },
    },
  },
  'ui.view_changed': {
    feature: 'navigation',
    priority: 'p3',
    source: 'client',
    owner: 'web',
    description: 'A person opened another main view.',
    properties: {
      view: {
        kind: 'enum',
        values: ['notes', 'tasks', 'daily', 'search', 'trash', 'settings'],
      },
    },
  },
} as const satisfies Readonly<Record<string, EventSpec>>;

export type AnalyticsCatalog = typeof analyticsCatalog;

export type AnalyticsEventName = keyof AnalyticsCatalog;

/** The properties that one event needs, typed from its catalog entry. */
export type AnalyticsProperties<N extends AnalyticsEventName> =
  N extends AnalyticsEventName ? PropertiesOf<AnalyticsCatalog[N]> : never;

export const analyticsEventNames: readonly AnalyticsEventName[] = Object.freeze(
  Object.keys(analyticsCatalog).filter(isAnalyticsEventName),
);

export function isAnalyticsEventName(
  value: string,
): value is AnalyticsEventName {
  return Object.hasOwn(analyticsCatalog, value);
}

/** The events of one source. */
export type AnalyticsEventOf<S extends EventSpec['source']> = {
  [N in AnalyticsEventName]: AnalyticsCatalog[N]['source'] extends S
    ? N
    : never;
}[AnalyticsEventName];

/** The spec of one event, through the wide type. */
export function analyticsSpec(name: AnalyticsEventName): EventSpec {
  return analyticsCatalog[name];
}
