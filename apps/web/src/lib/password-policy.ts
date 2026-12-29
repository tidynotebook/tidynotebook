/**
 * The words of the one password policy of this product.
 *
 * Every screen that sets a new password reads the rule here: first-run
 * setup, an accepted invitation, and the publish dialog, which guards a
 * published link. The bounds come from `passwordBounds` of `@tidynotebook/core`,
 * which the server and the contract state too.
 *
 * The rule is stated under a field from the start, and the refusal names the
 * same rule in the same words, so nobody learns a requirement from a failure.
 */

import {
  passwordBounds,
  passwordProblem as boundsProblem,
} from '@tidynotebook/core';

/** The shortest password that the server accepts. */
export const minPasswordLength: number = passwordBounds.minLength;

/**
 * The longest password that the server accepts.
 *
 * A person does not reach this bound by typing, but a paste from a password
 * manager can. The screen states it here rather than letting the server
 * answer a refusal that names no rule.
 */
export const maxPasswordLength: number = passwordBounds.maxLength;

/** The rule of a password field, stated before anything is submitted. */
export const passwordRule = `Use at least ${String(minPasswordLength)} characters.`;

/** The refusal of a password that the second field repeats in another way. */
export const differentPasswords = 'The two passwords are not the same.';

/**
 * States why a password is refused, or `null` when it is accepted.
 */
export function passwordProblem(password: string): string | null {
  const problem = boundsProblem(password);
  if (problem === 'too_short') return `Too short. ${passwordRule}`;
  if (problem === 'too_long')
    return `Too long. Use no more than ${String(maxPasswordLength)} characters.`;
  return null;
}

/**
 * The error at a new password and its second field. An empty field has the
 * message of a necessary field, so it gives no error here.
 */
export function newPasswordError(password: string, again: string): string {
  if (password === '') return '';
  return (
    passwordProblem(password) ??
    (again === '' || again === password ? '' : differentPasswords)
  );
}
