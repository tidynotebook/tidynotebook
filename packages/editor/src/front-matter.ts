/**
 * The properties of a note: the YAML front matter between two lines of `---`
 * at its start.
 *
 * The properties stay text, so each other Markdown tool reads them. The
 * grammar of `./language.ts` says where they stand. Front matter with no
 * closing line has no properties yet, as on the published page.
 */
import { startCompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { EditorState, TransactionSpec } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import type { PreviewRange } from './live-preview/canvas.ts';
import type { SlashCommand } from './slash-menu.ts';

/** The lines `---` around the properties, or null when one is not there. */
export function frontMatterFences(
  node: SyntaxNode,
): { readonly open: PreviewRange; readonly close: PreviewRange } | null {
  const [open, close] = node.getChildren('DashLine');
  return open === undefined || close === undefined ? null : { open, close };
}

/** The range from the first line of the note to the closing `---`, or null. */
export function frontMatterRange(state: EditorState): PreviewRange | null {
  const node = syntaxTree(state).topNode.getChild('Frontmatter');
  const fences = node === null ? null : frontMatterFences(node);
  return fences === null
    ? null
    : { from: fences.open.from, to: fences.close.from };
}

/** The change that makes the properties, or that only goes to their end. */
export function propertiesSpec(state: EditorState): TransactionSpec {
  const front = frontMatterRange(state);
  if (front !== null)
    return { selection: { anchor: Math.max(front.from, front.to - 1) } };
  const lines = '---\ntags: ';
  return {
    changes: { from: 0, insert: `${lines}\n---\n\n` },
    selection: { anchor: lines.length },
  };
}

export const propertiesCommand: SlashCommand = {
  id: 'properties',
  label: 'Properties',
  keywords: 'yaml front matter metadata tags fields',
  hint: null,
  group: 'Insert',
  spec: propertiesSpec,
  after: startCompletion,
};
