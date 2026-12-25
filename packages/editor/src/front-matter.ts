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
import { frontMatterLines } from '@tidynotebook/markdown';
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

/**
 * The change that makes the properties, or that only goes to their end.
 *
 * The text and not the tree says whether they exist. The tree does not know
 * each form that the lists of tags read, and a second block above the first
 * takes the tags of the note away.
 */
export function propertiesSpec(state: EditorState): TransactionSpec {
  const text = state.doc.toString();
  const front = frontMatterLines(text);
  if (front !== null && front.close > front.inside)
    return { selection: { anchor: front.close - 1 } };
  const from = front?.inside ?? (text.startsWith('\uFEFF') ? 1 : 0);
  const before = front === null ? '---\ntags: ' : 'tags: ';
  const after = front === null ? '\n---\n\n' : '\n';
  return {
    changes: { from, insert: `${before}${after}` },
    selection: { anchor: from + before.length },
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
