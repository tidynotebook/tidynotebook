import type { Text } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';

/**
 * The target of an inline link or image, or null when it has none.
 *
 * An address in the label is a `URL` child of the same node, before the
 * target. Only the target follows the second mark, which closes the label.
 */
export function linkTarget(node: SyntaxNode): SyntaxNode | null {
  const labelEnd = node.getChildren('LinkMark')[1]?.to ?? node.to;
  return node.getChildren('URL').find((url) => url.from >= labelEnd) ?? null;
}

/** Whether an address is the target of the link or image that holds it. */
export function isLinkTarget(url: SyntaxNode): boolean {
  const owner = url.parent;
  return (
    owner !== null &&
    (owner.name === 'Link' || owner.name === 'Image') &&
    linkTarget(owner)?.from === url.from
  );
}

/** Whether a link or image has a target or the label of a definition. */
export function namesTarget(node: SyntaxNode): boolean {
  return linkTarget(node) !== null || node.getChild('LinkLabel') !== null;
}

/**
 * The link or image that holds an address, or null for a bare address.
 *
 * Square brackets with no target are plain text, so they hold nothing.
 */
export function linkAround(node: SyntaxNode): SyntaxNode | null {
  for (let owner = node.parent; owner !== null; owner = owner.parent)
    if ((owner.name === 'Link' || owner.name === 'Image') && namesTarget(owner))
      return owner;
  return null;
}

/** The text of a target, without the brackets of `[label](<a b>)`. */
export function targetText(doc: Text, target: SyntaxNode): string {
  const text = doc.sliceString(target.from, target.to);
  return text.startsWith('<') && text.endsWith('>') ? text.slice(1, -1) : text;
}
