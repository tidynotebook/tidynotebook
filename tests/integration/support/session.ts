/**
 * The setup session of an integration test file.
 *
 * A file that signs in once at module level sends every later request with
 * that cookie. When the setup sign-in failed, each test ran as nobody, and one
 * refusal became dozens of 401 answers and foreign key errors that hid the
 * cause. These helpers stop the file at the step that failed.
 *
 * `TIDYNOTEBOOK_TEST_DIAGNOSTICS=1` prints one line for each setup request: the
 * step, the status, the elapsed time, a recognized problem code, and whether
 * a session cookie arrived. No body and no cookie value is printed.
 */
import process from 'node:process';
import { signInWithPassword } from '@tidynotebook/api-client';

/** The name of the session cookie of the server (`better-auth.ts`). */
export const sessionCookieName = 'notesapp_session';

export const setupDiagnostics =
  process.env.TIDYNOTEBOOK_TEST_DIAGNOSTICS === '1';

/** The `Cookie` header that a browser sends for these `Set-Cookie` values. */
export function cookieHeader(values: readonly string[]): string {
  return values
    .map((entry) => (entry.split(';')[0] ?? '').trim())
    .filter((entry) => entry !== '' && !entry.endsWith('='))
    .join('; ');
}

/** A generated client answer, as the setup reads it. */
export type SetupAnswer = {
  readonly response?: Response;
  readonly error?: unknown;
};

/** The problem code of an error body, when it has the expected shape. */
function problemCode(error: unknown): string | null {
  if (error === null || typeof error !== 'object') return null;
  const code: unknown = Object.fromEntries(Object.entries(error)).code;
  return typeof code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(code)
    ? code
    : null;
}

function hasSessionCookie(values: readonly string[]): boolean {
  return values.some((entry) => {
    const [pair = ''] = entry.split(';');
    const separator = pair.indexOf('=');
    return (
      separator > 0 &&
      pair.slice(0, separator).trim() === sessionCookieName &&
      pair.slice(separator + 1).trim() !== ''
    );
  });
}

function describe(
  step: string,
  answer: SetupAnswer,
  elapsedMs: number,
  session?: boolean,
): string {
  const status =
    answer.response === undefined
      ? 'no response'
      : String(answer.response.status);
  const code = problemCode(answer.error);
  return (
    `${step}: status ${status}, ${elapsedMs.toFixed(0)} ms` +
    (code === null ? '' : `, code ${code}`) +
    (session === undefined ? '' : `, session cookie ${session ? 'yes' : 'no'}`)
  );
}

/**
 * Sends one setup request and stops the file unless it answers 200.
 *
 * The error names the step, so a failure in CI shows its cause in place of
 * the failures that would follow it.
 */
export async function setupRequest<T extends SetupAnswer>(
  step: string,
  send: () => Promise<T>,
  options: { readonly session?: boolean } = {},
): Promise<T> {
  const started = performance.now();
  const answer = await send();
  const elapsed = performance.now() - started;
  const session =
    options.session === true
      ? hasSessionCookie(answer.response?.headers.getSetCookie() ?? [])
      : undefined;
  const line = describe(step, answer, elapsed, session);
  if (setupDiagnostics)
    process.stderr.write(`[setup ${new Date().toISOString()}] ${line}\n`);
  if (answer.response?.status !== 200 || session === false)
    throw new Error(`Integration setup failed at ${line}.`);
  return answer;
}

/** What a setup sign-in needs. */
export type SetupSignIn = {
  readonly email: string;
  readonly password: string;
  /** The `Origin` header of the browser. */
  readonly origin?: string;
  /** The server, when the file talks to more than one. */
  readonly baseUrl?: string;
  /** The step name in an error, such as `member sign-in`. */
  readonly step?: string;
};

/**
 * Signs in for the setup of a file, and answers the `Cookie` header.
 *
 * It needs a 200 answer with a session cookie, so no test of the file runs
 * without the session that it expects.
 */
export async function signInForSetup(input: SetupSignIn): Promise<string> {
  const answer = await setupRequest(
    input.step ?? 'sign-in',
    () =>
      signInWithPassword({
        ...(input.baseUrl === undefined ? {} : { baseUrl: input.baseUrl }),
        headers: { origin: input.origin ?? 'http://127.0.0.1' },
        body: { email: input.email, password: input.password },
      }),
    { session: true },
  );
  return cookieHeader(answer.response?.headers.getSetCookie() ?? []);
}
