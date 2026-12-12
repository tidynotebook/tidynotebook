import type { WorkspaceIcon, WorkspaceIconColor } from '@tidynotebook/core';

/**
 * The icon that the Edit workspace dialog sends, and whether it changed.
 *
 * The server owns the rule for valid letters. A browser can hold older or
 * newer Unicode data than the server, so it could refuse an emoji the server
 * stored and block every later edit of that workspace. This draft therefore
 * never refuses letters: unchanged letters are not sent, and changed ones go
 * to the server, which answers 400 when they are not valid.
 */
export function workspaceIconDraft(
  stored: WorkspaceIcon | undefined,
  letters: string,
  color: WorkspaceIconColor | null,
): { readonly changed: boolean; readonly icon: WorkspaceIcon } {
  const typed = letters.trim();
  const text = typed === '' ? null : typed;
  const storedText = stored?.text ?? null;
  return {
    changed:
      (text === null ? null : text.toUpperCase()) !==
        (storedText === null ? null : storedText.toUpperCase()) ||
      color !== (stored?.color ?? null),
    icon: { text, color },
  };
}
