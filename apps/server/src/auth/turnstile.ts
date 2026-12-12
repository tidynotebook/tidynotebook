/**
 * The optional Cloudflare Turnstile check of a sign-up (record 0261).
 *
 * The check is off unless `TIDYNOTEBOOK_SIGNUP_TURNSTILE` is `on`. A
 * self-hosted installation that sets nothing loads no script of Cloudflare
 * and sends nothing to it. When the check is on, the sign-up form shows the
 * widget, and the server sends the token of the widget to the siteverify
 * service of Cloudflare before it reads the address. A sign-up without a
 * token that passes is refused with `human_check_failed`.
 *
 * This module holds the configuration and the rule: what leaves the server
 * and how an answer is read. The one request to the service is in
 * `better-auth.ts`, beside the request of the breach check (record 0116).
 *
 * A service that does not answer refuses the sign-up. The check stops an
 * automated sign-up that uses the shared mail budget of the installation, and
 * a check that passed on an outage would remove that protection exactly when
 * a script can find out about it.
 */

export const turnstileVariables = [
  'TIDYNOTEBOOK_SIGNUP_TURNSTILE',
  'TIDYNOTEBOOK_TURNSTILE_SITE_KEY',
  'TIDYNOTEBOOK_TURNSTILE_SECRET_KEY',
] as const;

export type TurnstileEnvironment = Partial<
  Record<(typeof turnstileVariables)[number], string>
>;

/** The JSON Schema members of the variables, for the config schema. */
export const turnstileSchemaProperties = {
  TIDYNOTEBOOK_SIGNUP_TURNSTILE: { type: 'string', enum: ['on', 'off'] },
  TIDYNOTEBOOK_TURNSTILE_SITE_KEY: { type: 'string', maxLength: 256 },
  // A secret is checked where it is read, so no message of the schema
  // describes it.
  TIDYNOTEBOOK_TURNSTILE_SECRET_KEY: { type: 'string' },
} as const;

/** The Turnstile check of the installation, or `null` when it is off. */
export type TurnstileConfig = {
  readonly siteKey: string;
  readonly secretKey: string;
};

export type TurnstileRead =
  | { readonly ok: true; readonly config: TurnstileConfig | null }
  | { readonly ok: false; readonly issues: readonly string[] };

/** The action name that the widget sends and the server expects. */
export const turnstileAction = 'signup';

/** The longest token that the service issues, in characters. */
export const maxTurnstileTokenLength = 2048;

function isKeyText(value: string | undefined): value is string {
  return value !== undefined && /^[\x21-\x7e]{1,256}$/.test(value);
}

/**
 * Reads the Turnstile variables. `secretSource` names the variable that the
 * operator set for the secret key, its `_FILE` variable or itself, so a
 * message names what the operator wrote. A message never holds a value.
 */
export function readTurnstileConfig(
  raw: TurnstileEnvironment,
  secretSource: string,
): TurnstileRead {
  if (raw.TIDYNOTEBOOK_SIGNUP_TURNSTILE !== 'on')
    return { ok: true, config: null };
  const issues: string[] = [];
  const siteKey = raw.TIDYNOTEBOOK_TURNSTILE_SITE_KEY;
  const secretKey = raw.TIDYNOTEBOOK_TURNSTILE_SECRET_KEY;
  if (!isKeyText(siteKey))
    issues.push(
      'TIDYNOTEBOOK_TURNSTILE_SITE_KEY: the Turnstile check needs the site key of the widget. Copy it from the Turnstile page of the Cloudflare dashboard, or set TIDYNOTEBOOK_SIGNUP_TURNSTILE to off.',
    );
  if (!isKeyText(secretKey))
    issues.push(
      `${secretSource}: the Turnstile check needs the secret key of the widget, as printable characters with no spaces. Copy it from the Turnstile page of the Cloudflare dashboard, or set TIDYNOTEBOOK_SIGNUP_TURNSTILE to off.`,
    );
  if (issues.length > 0 || siteKey === undefined || secretKey === undefined)
    return { ok: false, issues };
  return { ok: true, config: { siteKey, secretKey } };
}

/** What the server sends to the siteverify service for one token. */
export type TurnstileQuery = {
  readonly secret: string;
  readonly response: string;
  readonly remoteip: string;
};

/**
 * Sends one query to the siteverify service, and answers its parsed JSON
 * body, or `null` when the service did not answer in time or answered a
 * failure.
 */
export type TurnstileVerify = (query: TurnstileQuery) => Promise<unknown>;

/** Reads a member of an unknown value. */
function member(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  return Object.fromEntries(Object.entries(value))[key];
}

/**
 * Whether one token passes. A token that is absent, too long, or that the
 * service does not accept fails. An answer for another action fails too, so
 * a token of another form of the same site key does not count here.
 */
export async function turnstilePasses(
  config: TurnstileConfig,
  token: string | null,
  remoteip: string,
  verify: TurnstileVerify,
): Promise<boolean> {
  if (token === null || token === '' || token.length > maxTurnstileTokenLength)
    return false;
  let answer: unknown;
  try {
    answer = await verify({
      secret: config.secretKey,
      response: token,
      remoteip,
    });
  } catch {
    return false;
  }
  if (member(answer, 'success') !== true) return false;
  const action = member(answer, 'action');
  // The test keys of Cloudflare answer an empty action.
  return action === undefined || action === '' || action === turnstileAction;
}
