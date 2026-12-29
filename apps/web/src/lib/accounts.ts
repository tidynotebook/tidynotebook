/**
 * What the account screens show and offer.
 *
 * The accounts page of an administrator, the page that accepts an
 * invitation, and the account section of Settings read every word, every
 * fact of a row, and every offered action from here, so a rule that decides
 * what a person sees has one unit test and no screen repeats it.
 *
 * The interface hides an action that would fail. That is a courtesy and not
 * the guarantee: the server and the database refuse the same change.
 */
import type {
  AccountSummary,
  Invitation,
  SettingSource,
} from '@tidynotebook/api-client';
import { productName, type OpenRegistrationPart } from '@tidynotebook/core';
import { relativeTime } from './relative-time.ts';
import { signUpRoute } from './account-routes.ts';
import { storageLine } from './byte-words.ts';

/** The problem with a display name, or `null` when it can be saved. */
export function profileNameProblem(value: string): string | null {
  const name = value.trim();
  if (name === '') return 'Enter a name.';
  if (Array.from(name).length > 256)
    return 'Use a name with no more than 256 characters.';
  return null;
}

/** The shape of an invitation token, as the contract states it. */
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

/**
 * The token of an invitation link, or `null` when the fragment holds none.
 *
 * The token travels in the fragment, so no server log and no `Referer`
 * header holds it.
 */
export function invitationTokenOf(hash: string): string | null {
  const token = hash.startsWith('#') ? hash.slice(1) : hash;
  return tokenPattern.test(token) ? token : null;
}

/**
 * The words and the way out for a link that opens no invitation. The server
 * does not say why, so a signed-in person who used the link reads here where
 * the workspace is.
 */
export function refusedInvitation(signedIn: boolean): {
  readonly message: string;
  readonly action: string;
} {
  const reason = 'It expired, was revoked or was used already.';
  return signedIn
    ? {
        message: `${reason} If you accepted this invitation before, open ${productName}. The workspace is in your list. If not, ask for a new invitation.`,
        action: `Open ${productName}`,
      }
    : {
        message: `${reason} Ask for a new invitation.`,
        action: 'Go to my notes',
      };
}

/**
 * The words of each part that open registration needs. The type of the core
 * holds the keys, so a part that the core adds or drops fails the type check
 * here.
 */
const words: Readonly<Record<OpenRegistrationPart, string>> = {
  mail: 'a mail server',
  'legal-documents': 'the terms and the privacy notice',
};

/** The words of a part, by the name that a refusal carries. */
const partWords: ReadonlyMap<string, string> = new Map(Object.entries(words));

/** The missing parts that a refusal of open registration names. */
export function missingPartsOf(error: unknown): string[] {
  if (error === null || typeof error !== 'object') return [];
  const missing: unknown = Object.fromEntries(Object.entries(error))['missing'];
  return Array.isArray(missing)
    ? missing.filter((part): part is string => typeof part === 'string')
    : [];
}

/**
 * The sentence of a refused change to open registration, which names each
 * missing part so the operator knows what to set.
 */
export function openRegistrationMissingText(
  missing: readonly string[],
): string {
  const named = missing.map((part) => partWords.get(part) ?? part);
  if (named.length === 0)
    return 'Open registration needs parts that this installation does not have.';
  const list =
    named.length === 1
      ? (named[0] ?? '')
      : `${named.slice(0, -1).join(', ')} and ${named.at(-1) ?? ''}`;
  const pages = [
    missing.includes('mail') ? 'the Mail page' : '',
    missing.includes('legal-documents') ? 'the Legal documents page' : '',
  ].filter(Boolean);
  return [
    `Anybody can sign up only when the installation has ${list}.`,
    ...(pages.length === 0
      ? []
      : [`Open ${pages.join(' and ')} to set this up.`]),
  ].join(' ');
}

/** The shape of a verification token, as the contract states it. */
const verificationTokenPattern = /^[A-Za-z0-9_.-]{1,512}$/;

/** The token of a verification link, or `null` when the fragment holds none. */
export function verificationTokenOf(hash: string): string | null {
  const token = hash.startsWith('#') ? hash.slice(1) : hash;
  return verificationTokenPattern.test(token) ? token : null;
}

/** The shape of a reset token, as the contract states it. */
const resetTokenPattern = /^[A-Za-z0-9_-]{1,512}$/;

/** The token of a reset link, or `null` when the fragment holds none. */
export function resetTokenOf(hash: string): string | null {
  const token = hash.startsWith('#') ? hash.slice(1) : hash;
  return resetTokenPattern.test(token) ? token : null;
}

/** A closed registration cannot offer another signup verification link. */
export function verificationRecoveryOf(
  reason: 'registration_closed' | 'verification_invalid',
): {
  readonly path: string;
  readonly label: string;
} {
  return reason === 'registration_closed'
    ? { path: '/login', label: 'Go to sign in' }
    : { path: signUpRoute, label: 'Get a new link' };
}

/** The bytes of one gigabyte. Matches plan limits and displayed usage. */
const gigabyte = 1000 * 1000 * 1000;

/** A limit in GB, as the administrator limit field shows it. */
export function gigabytesOf(bytes: number): string {
  return (bytes / gigabyte).toFixed(9).replace(/\.?0+$/, '');
}

/**
 * The bytes of a limit that a person typed in GB, or `null` for a text
 * that is not a positive number.
 */
export function bytesOfGigabytes(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const bytes = Math.round(Number(trimmed) * gigabyte);
  if (!Number.isSafeInteger(bytes) || bytes < 1) return null;
  return bytes;
}

/** Clears the shown account if it is this one, and keeps another account. */
export function unlessAccount({ accountId }: AccountSummary) {
  return (shown: AccountSummary | null): AccountSummary | null =>
    shown?.accountId === accountId ? null : shown;
}

/**
 * The name of an account in a row.
 *
 * Registration stores the address as the name when a person gives none, so a
 * name that repeats the address is no name.
 */
export function accountName(account: AccountSummary): string {
  if (
    account.name !== null &&
    account.name !== '' &&
    account.name !== account.email
  )
    return account.name;
  return account.email ?? 'Account';
}

/** The word of an installation role. */
export function roleWord(role: AccountSummary['installationRole']): string {
  return role === 'administrator' ? 'Administrator' : 'Member';
}

/**
 * The facts of one account row, in the order a person reads them.
 *
 * The first two show on the row. The rest go to the tooltip of the line,
 * because a row states one name and a small number of facts.
 */
export function accountFacts(account: AccountSummary, now: number): string[] {
  const facts: string[] = [];
  if (account.self) facts.push('You');
  facts.push(roleWord(account.installationRole));
  if (account.state === 'disabled') facts.push('Disabled');
  // A locked account keeps only the way to unlock it.
  if (account.controls.standing === 'locked') facts.push('Locked');
  facts.push(
    // The last activity is the last use of a session that still exists, so
    // an account that signed out on every device has none.
    account.lastActiveAt === null
      ? 'Not signed in'
      : `Active ${relativeTime(account.lastActiveAt, now)}`,
  );
  const line = storageLine(account.storage);
  if (line !== '') facts.push(line);
  if (
    account.name !== null &&
    account.name !== account.email &&
    account.email !== null
  )
    facts.push(account.email);
  return facts;
}

/** How many accounts are enabled administrators. */
export function enabledAdministrators(
  accounts: readonly AccountSummary[],
): number {
  return accounts.filter(
    (account) =>
      account.installationRole === 'administrator' &&
      account.state === 'enabled',
  ).length;
}

/** One change that an administrator can make to one account. */
export type AccountAction =
  | 'make-administrator'
  | 'make-member'
  | 'disable'
  | 'enable'
  | 'change-controls'
  | 'remove';

/**
 * The actions that one account row offers.
 *
 * The last enabled administrator offers no change that would leave the
 * installation without one. The account of the reader offers no removal here,
 * because an own account is removed from Settings with the password.
 */
export function accountActions(
  account: AccountSummary,
  administrators: number,
): AccountAction[] {
  const lastAdministrator =
    account.installationRole === 'administrator' &&
    account.state === 'enabled' &&
    administrators <= 1;
  const actions: AccountAction[] = [];
  if (account.installationRole === 'member') actions.push('make-administrator');
  else if (!lastAdministrator) actions.push('make-member');
  if (account.state === 'disabled') actions.push('enable');
  else if (!lastAdministrator) actions.push('disable');
  actions.push('change-controls');
  if (!account.self && !lastAdministrator) actions.push('remove');
  return actions;
}

/** The label of one account action. */
export function accountActionLabel(action: AccountAction): string {
  switch (action) {
    case 'make-administrator':
      return 'Make administrator';
    case 'make-member':
      return 'Make member';
    case 'disable':
      return 'Disable';
    case 'enable':
      return 'Enable';
    case 'change-controls':
      return 'Change limits and access';
    case 'remove':
      return 'Delete account';
  }
}

/** The sentence after a change of the role or of the access of an account. */
export function accountUpdateNotice(
  change: Partial<Pick<AccountSummary, 'installationRole' | 'state'>>,
  name: string,
): string {
  if (change.installationRole !== undefined)
    return change.installationRole === 'administrator'
      ? `${name} is an administrator now.`
      : `${name} is a member now.`;
  return change.state === 'disabled'
    ? `${name} is disabled. The account is signed out and cannot sign in.`
    : `${name} is enabled. The account can sign in again.`;
}

/** The time that an invitation works, in whole days or in hours. */
export function lifetimeWords(hours: number): string {
  const [count, unit] =
    hours % 24 === 0 ? [hours / 24, 'day'] : [hours, 'hour'];
  return `${String(count)} ${count === 1 ? unit : `${unit}s`}`;
}

/** The facts of one invitation row. */
export function invitationFacts(invitation: Invitation, now: number): string[] {
  return [
    invitation.state === 'expired'
      ? 'Expired'
      : `Expires ${relativeTime(invitation.expiresAt, now)}`,
    invitation.mailed ? 'Sent by email' : 'Link shown once',
  ];
}

/**
 * The sentences of a registration policy. A policy that the server
 * environment names is locked, so the page says where it changes.
 */
export function registrationPolicyText(
  policy: 'invitation' | 'open',
  source: SettingSource,
): string {
  const rule =
    policy === 'invitation'
      ? 'Only a person with an invitation can make an account.'
      : 'A person who proves their address can make an account.';
  return source === 'environment'
    ? `${rule} The server environment sets this, so it changes there and not on this page.`
    : rule;
}

/** Whether the page can change the registration policy. */
export function registrationPolicyLocked(source: SettingSource): boolean {
  return source === 'environment';
}

/** The browser title and page heading state the same verification outcome. */
export function verificationTitleOf(
  state: 'loading' | 'unreachable' | 'verified' | 'invalid' | 'password',
  reason?: 'registration_closed' | 'verification_invalid',
): string {
  return state === 'verified'
    ? 'Email verified'
    : state === 'password'
      ? 'Set your password'
      : state === 'invalid'
        ? reason === 'registration_closed'
          ? 'New accounts are closed'
          : 'This link no longer works'
        : 'Check your email';
}
