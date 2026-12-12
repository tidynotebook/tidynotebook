/**
 * The one-time code of the first account of a self-hosted installation.
 *
 * The init command of `deploy/compose.yaml` writes a random code into the
 * secrets folder. While no account exists, the server prints it once at each
 * start, and the setup form asks for it, so a stranger who reaches a new
 * installation first cannot make its administrator. After the first account
 * exists the code is never printed and never read again. An installation
 * that names no code keeps the setup without a code.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Whether a given code is the expected code, in a time that does not depend
 * on where the two differ. The digests have one length, so a code of the
 * wrong length takes the same path as any other wrong code.
 */
export function setupCodeMatches(
  expected: string,
  given: string | undefined,
): boolean {
  if (given === undefined) return false;
  const digest = (value: string): Buffer =>
    createHash('sha256').update(value, 'utf8').digest();
  return timingSafeEqual(digest(expected), digest(given));
}

/**
 * The line that tells the operator the code. It goes to the standard output
 * of the process, not to the structured log, so no log export or error report
 * ever carries it.
 */
export function setupCodeLine(code: string): string {
  return `Tidy Notebook: setup code ${code}. Enter it on the setup page to create the first account. The server prints it only while no account exists.\n`;
}

/** Prints the code once when the installation has no account yet. */
export async function announceSetupCode(
  code: string | null,
  hasAccount: () => Promise<boolean>,
  write: (line: string) => void,
): Promise<void> {
  if (code === null || (await hasAccount())) return;
  write(setupCodeLine(code));
}
