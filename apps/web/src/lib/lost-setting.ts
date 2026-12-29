/** The texts of Settings that are not saved, and whose page is closed. */
let account: string | null = null;
const texts = new Map<string, string>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

/** States a text to its person, by the label of its field. */
export function loseSetting(
  accountId: string | null,
  label: string,
  text: string,
): void {
  if (account !== accountId) texts.clear();
  account = accountId;
  texts.set(label, text);
  tell();
}

/** A new save replaces the lost text of a field. No label is for all fields. */
export function forgetLostSetting(label?: string): void {
  if (label === undefined) texts.clear();
  else texts.delete(label);
  tell();
}

export function lostSettings(accountId: string | null): string {
  return account === accountId
    ? [...texts].map(([label, text]) => `${label} "${text}"`).join(', ')
    : '';
}

export function onLostSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
