/** Touch screens wait for a direct input tap before showing their keyboard. */
export function isTouchInput(): boolean {
  return (
    typeof window !== 'undefined' &&
    (navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches)
  );
}

/**
 * The type of a text input, and the settings that go with it.
 *
 * `exact` shows its text, such as the password of a published link. The
 * device must not check, change, fill in or save that text.
 */
export function inputSettings(
  type: string | undefined,
): React.InputHTMLAttributes<HTMLInputElement> {
  if (type !== 'exact') return { type: type ?? 'text' };
  return {
    type: 'text',
    autoComplete: 'off',
    autoCapitalize: 'none',
    autoCorrect: 'off',
    spellCheck: false,
  };
}
