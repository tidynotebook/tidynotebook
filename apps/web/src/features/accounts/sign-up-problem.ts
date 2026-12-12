import { problemCode } from '../../lib/problem-text.ts';

/**
 * The sentence of a sign-up refusal that only the sign-up form meets.
 *
 * It stays in the chunk of the sign-up route and out of the problem map of
 * `problem-text.ts`, which the first screen loads. `null` leaves the refusal
 * to the common problem sentence.
 */
export function signUpProblemSentence(error: unknown): string | null {
  return problemCode(error) === 'sign_ups_paused'
    ? 'Sign-ups are paused for today. Try again tomorrow.'
    : null;
}
