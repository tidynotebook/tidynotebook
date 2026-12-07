/**
 * The setup session of an integration test file.
 *
 * A file that signs in once at module level and then sends every request with
 * that cookie must stop when the sign-in fails. Before this helper, a failed
 * setup sign-in let every test run as nobody, and one refusal became dozens of
 * 401 answers and foreign key errors that hid the cause.
 *
 * `NOTESAPP_TEST_DIAGNOSTICS=1` prints the time and the answer of each setup
 * step to standard error. Cookie values are never printed.
 */
import process from 'node:process';
import { signInWithPassword } from '@notesapp/api-client';

/** Whether the run asked for setup diagnostics. */
export const setupDiagnostics = process.env.NOTESAPP_TEST_DIAGNOSTICS === '1';

/** Writes one diagnostic line when the run asked for them. */
export function diagnoseSetup(message: string): void {
  if (setupDiagnostics)
    process.stderr.write(`[setup ${new Date().toISOString()}] ${message}\n`);
}

/** The `Cookie` header that a browser sends for these `Set-Cookie` values. */
export function cookieHeader(values: readonly string[]): string {
  return values
    .map((entry) => (entry.split(';')[0] ?? '').trim())
    .filter((entry) => entry !== '' && !entry.endsWith('='))
    .join('; ');
}

/** Runs one setup step, and reports its time when diagnostics are on. */
export async function setupStep<T>(
  step: string,
  run: () => Promise<T>,
): Promise<T> {
  const started = performance.now();
  try {
    return await run();
  } finally {
    diagnoseSetup(
      `${step} took ${(performance.now() - started).toFixed(0)} ms`,
    );
  }
}

/** A generated client answer, as the setup reads it. */
export type SetupAnswer = {
  readonly response?: Response;
  readonly error?: unknown;
};

/**
 * Stops the file when a setup request did not succeed.
 *
 * The error names the step, the status, and the error body, so a failure in
 * CI shows its cause in place of the failures that would follow it.
 */
export function requireSetup(step: string, answer: SetupAnswer): Response {
  const response = answer.response;
  diagnoseSetup(`${step} answered ${String(response?.status ?? 'nothing')}`);
  if (response === undefined || !response.ok)
    throw new Error(
      `Integration setup: ${step} answered ${String(response?.status ?? 'no response')} ${JSON.stringify(answer.error)}.`,
    );
  return response;
}

/** What a setup sign-in needs. */
export type SetupSignIn = {
  readonly email: string;
  readonly password: string;
  /** The `Origin` header of the browser. */
  readonly origin?: string;
  /** The server, when the file talks to more than one. */
  readonly baseUrl?: string;
  /** A name for the step in an error, such as `owner sign-in`. */
  readonly step?: string;
};

/**
 * Signs in for the setup of a file, and answers the `Cookie` header.
 *
 * It throws when the sign-in fails or starts no session, so no test of the
 * file runs without the session that it expects.
 */
export async function signInForSetup(input: SetupSignIn): Promise<string> {
  const step = input.step ?? 'sign-in';
  const answer = await setupStep(step, () =>
    signInWithPassword({
      ...(input.baseUrl === undefined ? {} : { baseUrl: input.baseUrl }),
      headers: { origin: input.origin ?? 'http://127.0.0.1' },
      body: { email: input.email, password: input.password },
    }),
  );
  const response = requireSetup(step, answer);
  const values = response.headers.getSetCookie();
  const cookie = cookieHeader(values);
  if (cookie === '')
    throw new Error(
      `Integration setup: ${step} answered ${String(response.status)} with no session cookie (cookies [${values
        .map((entry) => (entry.split('=')[0] ?? '').trim())
        .join(', ')}]).`,
    );
  return cookie;
}
