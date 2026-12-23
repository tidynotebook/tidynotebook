import { problemCode } from '../../lib/problem-text.ts';

/** Whether the server refused a sign-up because it cannot send the message. */
export function signUpMailPaused(error: unknown): boolean {
  return problemCode(error) === 'sign_ups_paused';
}

/**
 * The sentence of a sign-up whose message cannot go. A sign-up with Google
 * needs no message.
 *
 * It stays in the chunk of the sign-up route and out of the problem map of
 * `problem-text.ts`, which the first screen loads.
 */
export function signUpMailPausedSentence(googleSignIn: boolean): string {
  return googleSignIn
    ? 'We cannot send email now. Continue with Google to make your account, or try again later.'
    : 'We cannot send email now. Try again later.';
}
