/**
 * The controls of an account (record 0189).
 *
 * An account carries a storage limit, a text limit, a published transfer
 * limit and a download limit, a standing that is `active` or `locked`, a
 * removal time while it is locked, and a switch for each feature that a later
 * design makes switchable. A null limit is no limit.
 *
 * The controls carry a revision that the database raises on each change, and
 * a write names the revision that it read. The database refuses a write whose
 * revision differs, so a write that was made from an old state cannot replace
 * a newer one. The rule of a change lives here, so the accounts page of an
 * administrator and the operator API decide one change the same way.
 *
 * With no setting of the operator, every account is active, has every
 * feature, and has no text, transfer or download limit, so a self-hosted
 * installation needs no action.
 */
import { fail, ok, type Result } from '../files/model.ts';
import type { InstallationRole } from './installation.ts';

/**
 * The largest byte limit, which is the largest integer that a JSON number
 * carries without loss.
 */
export const maxAccountLimitBytes = BigInt(Number.MAX_SAFE_INTEGER);

/** Whether an account uses every operation or a fixed list (record 0201). */
export type ControlStanding = 'active' | 'locked';

/** Every standing, for a transport that narrows a stored text. */
export const controlStandings: readonly ControlStanding[] = [
  'active',
  'locked',
];

/** The switch of each switchable feature. Every switch is on by default. */
export type AccountFeatures = {
  readonly teams: boolean;
  readonly collaboration: boolean;
};

/** Limits supplied by an operator. A null value uses installation defaults. */
export type AccountPlanLimits = {
  readonly ownedWorkspaces?: number;
  readonly publishing?: boolean;
  readonly externalReminders?: boolean;
};

/** A feature that an operator can turn off for a plan, such as a free plan. */
export type AccountPlanFeature = Exclude<
  keyof AccountPlanLimits,
  'ownedWorkspaces'
>;

export function isAccountPlanLimits(
  value: unknown,
): value is AccountPlanLimits {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return false;
  return Object.entries(value).every(([key, entry]) => {
    if (key === 'ownedWorkspaces')
      return (
        typeof entry === 'number' &&
        Number.isInteger(entry) &&
        entry >= 1 &&
        entry <= 10000
      );
    return (
      (key === 'publishing' || key === 'externalReminders') &&
      typeof entry === 'boolean'
    );
  });
}

export const accountPlanMessages = {
  workspace_collaboration_off:
    'This workspace is read-only for members. The owner can restore editing with a plan that includes collaboration.',
  workspace_limit:
    'Your plan has no room for another workspace. Use an existing workspace or change plans.',
  publishing_off:
    'Your plan does not include publishing. Change plans to publish notes.',
  reminder_service_off:
    'Your plan supports browser notifications. Change plans to use other reminder services.',
};

/** The controls of one account and their revision. */
export type AccountControls = {
  readonly revision: number;
  readonly standing: ControlStanding;
  /** The removal time of a locked account, as ISO 8601, or `null`. */
  readonly removalAt: string | null;
  readonly trialEndsAt: string | null;
  readonly trialState: 'none' | 'active' | 'expired' | 'ended';
  readonly limitBytes: bigint;
  readonly textLimitBytes: bigint | null;
  readonly publishedTransferLimitBytes: bigint | null;
  readonly downloadLimitBytes: bigint | null;
  readonly memberLimit: number | null;
  readonly features: AccountFeatures;
  readonly planLimits?: AccountPlanLimits | null;
};

/**
 * Whether a write of the controls ended a trial that the expiry sweep did not
 * end first. The sweep locks an account whose trial expired and keeps its
 * trial open, so a locked account with an open trial already had its end.
 */
export function controlsEndedTrial(
  before: Pick<AccountControls, 'standing' | 'trialState'>,
  after: Pick<AccountControls, 'trialState'>,
): boolean {
  return (
    (before.trialState === 'active' || before.trialState === 'expired') &&
    before.standing === 'active' &&
    after.trialState === 'ended'
  );
}

/**
 * One change of the controls, as a transport read it.
 *
 * The standing reaches this package from a request body, so it is a text that
 * the change narrows. A member that is absent keeps its value.
 */
export type ControlsChange = {
  /** The revision of the controls that the writer read. */
  readonly revision: number;
  readonly standing?: string | undefined;
  readonly removalAt?: string | null | undefined;
  readonly limitBytes?: bigint | undefined;
  readonly textLimitBytes?: bigint | null | undefined;
  readonly publishedTransferLimitBytes?: bigint | null | undefined;
  readonly downloadLimitBytes?: bigint | null | undefined;
  readonly memberLimit?: number | null | undefined;
  readonly planLimits?: AccountPlanLimits | null | undefined;
  readonly features?:
    | {
        readonly teams?: boolean | undefined;
        readonly collaboration?: boolean | undefined;
      }
    | undefined;
};

/** What a store answers to a write of the controls. */
export type ControlsWrite =
  'written' | 'changed' | 'missing' | 'scheduled_removal_disabled';

/** Whether a limit is one that the controls can hold. */
function holdsLimit(value: bigint | null): boolean {
  return value === null || (value >= 1n && value <= maxAccountLimitBytes);
}

/** Whether a text is an instant that ISO 8601 states. */
function isInstant(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));
}

/**
 * The controls after one change, or the refusal of it.
 *
 * - A revision that is not the one that the writer read answers
 *   `controls_changed`. The database checks the same revision again, so two
 *   writers that read one revision write one change.
 * - Setting the standing to `active` clears the removal time, and only a
 *   locked account can have one. A change that names a removal time for an
 *   account that ends active is refused with `forbidden`.
 * - A limit outside the bounds of a JSON number, an unknown standing and a
 *   removal time that is not an instant are refused with `forbidden`.
 */
export function applyControlsChange(
  current: AccountControls,
  change: ControlsChange,
): Result<AccountControls> {
  if (change.revision !== current.revision) return fail('controls_changed');
  const standing =
    change.standing === undefined
      ? current.standing
      : controlStandings.find((known) => known === change.standing);
  if (standing === undefined) return fail('forbidden');
  const namedRemoval =
    change.removalAt !== undefined && change.removalAt !== null;
  if (namedRemoval && !isInstant(change.removalAt)) return fail('forbidden');
  if (standing === 'active' && namedRemoval) return fail('forbidden');
  const removalAt =
    standing === 'active'
      ? null
      : change.removalAt === undefined
        ? current.removalAt
        : change.removalAt === null
          ? null
          : new Date(change.removalAt).toISOString();
  const next: AccountControls = {
    revision: current.revision,
    standing,
    removalAt,
    trialEndsAt: current.trialEndsAt,
    trialState: current.trialEndsAt === null ? 'none' : 'ended',
    limitBytes: change.limitBytes ?? current.limitBytes,
    textLimitBytes:
      change.textLimitBytes === undefined
        ? current.textLimitBytes
        : change.textLimitBytes,
    publishedTransferLimitBytes:
      change.publishedTransferLimitBytes === undefined
        ? current.publishedTransferLimitBytes
        : change.publishedTransferLimitBytes,
    downloadLimitBytes:
      change.downloadLimitBytes === undefined
        ? current.downloadLimitBytes
        : change.downloadLimitBytes,
    memberLimit:
      change.memberLimit === undefined
        ? current.memberLimit
        : change.memberLimit,
    ...(change.planLimits !== undefined
      ? { planLimits: change.planLimits }
      : current.planLimits !== undefined
        ? { planLimits: current.planLimits }
        : {}),
    features: {
      teams: change.features?.teams ?? current.features.teams,
      collaboration:
        change.features?.collaboration ?? current.features.collaboration,
    },
  };
  if (
    (next.memberLimit !== null &&
      (!Number.isInteger(next.memberLimit) ||
        next.memberLimit < 0 ||
        next.memberLimit > 10000)) ||
    (next.planLimits != null && !isAccountPlanLimits(next.planLimits)) ||
    !holdsLimit(next.limitBytes) ||
    !holdsLimit(next.textLimitBytes) ||
    !holdsLimit(next.publishedTransferLimitBytes) ||
    !holdsLimit(next.downloadLimitBytes)
  )
    return fail('forbidden');
  return ok(next);
}

/**
 * Whether the controls fit the installation role of their account.
 *
 * An administrator is never locked. A locked account keeps only the list of
 * record 0201, so a locked administrator could administer nothing, and the
 * last one would leave the installation with nobody to unlock it (record
 * 0110). An administrator is made a member first.
 */
export function controlsFitRole(
  role: InstallationRole,
  controls: AccountControls,
): boolean {
  return !(role === 'administrator' && controls.standing === 'locked');
}

/** The controls that a new account starts with (record 0189). */
export type NewAccountSettings = {
  readonly limitBytes: bigint;
  readonly standing: ControlStanding;
  /**
   * Removal deadline from creation, or null. A trial stores it separately
   * until access expires. A locked account uses it directly.
   */
  readonly removeAfterSeconds: number | null;
  /** Opt-in access duration. Absence preserves existing registration. */
  readonly trialSeconds?: number | null;
  readonly textLimitBytes?: bigint | null;
  readonly publishedTransferLimitBytes?: bigint | null;
  readonly downloadLimitBytes?: bigint | null;
  readonly features?: AccountFeatures;
  readonly planLimits?: AccountPlanLimits | null;
};

/** The longest life of a new locked account that the configuration takes. */
export const maxRemoveAfterDays = 3650;

/** Whether the settings of a new account are ones that the store can hold. */
export function newAccountSettingsHold(settings: NewAccountSettings): boolean {
  if (settings.limitBytes < 1n || settings.limitBytes > maxAccountLimitBytes)
    return false;
  if (
    (settings.planLimits != null &&
      !isAccountPlanLimits(settings.planLimits)) ||
    !holdsLimit(settings.textLimitBytes ?? null) ||
    !holdsLimit(settings.publishedTransferLimitBytes ?? null) ||
    !holdsLimit(settings.downloadLimitBytes ?? null)
  )
    return false;
  const trial = settings.trialSeconds ?? null;
  if (
    trial !== null &&
    (!Number.isSafeInteger(trial) ||
      trial <= 0 ||
      trial > maxRemoveAfterDays * 86400 ||
      settings.standing !== 'active' ||
      (settings.removeAfterSeconds !== null &&
        settings.removeAfterSeconds <= trial))
  )
    return false;
  if (settings.removeAfterSeconds === null) return true;
  return (
    (settings.standing === 'locked' || trial !== null) &&
    Number.isSafeInteger(settings.removeAfterSeconds) &&
    settings.removeAfterSeconds > 0 &&
    settings.removeAfterSeconds <= maxRemoveAfterDays * 24 * 60 * 60
  );
}
