/**
 * The shared Markdown parser without the optional fence languages.
 * A structural read can load this module without bringing in their bundles.
 */
import { markdown } from '@codemirror/lang-markdown';
import { yamlFrontmatter } from '@codemirror/lang-yaml';
import {
  ensureSyntaxTree,
  Language,
  type LanguageDescription,
  LanguageSupport,
  syntaxTree,
  syntaxTreeAvailable,
} from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import { GFM } from '@lezer/markdown';
import {
  Parser,
  TreeFragment,
  type Input,
  type PartialParse,
  type Tree,
} from '@lezer/common';
import { autolinkMarkdownExtension } from './autolink-syntax.ts';
import { footnoteMarkdownExtension } from './footnote-syntax.ts';
import { highlightMarkdownExtension } from './highlight-markdown.ts';
import { mathMarkdownExtension } from './math-syntax.ts';
import { wikiLinkMarkdownExtension } from './wiki-link-syntax.ts';

/**
 * Reuses no text that a stopped Markdown parse did not read.
 *
 * Lezer Common 1.5.7 stores where a parse of a nested tree stopped as an
 * offset of the note and reads it as an offset of that tree. The Markdown of
 * a note with front matter starts later than the note, so a fence that the
 * parse had not finished counted as finished and stayed so. Each stop is
 * kept here as an offset of its tree.
 */
class PartialMarkdownParser extends Parser {
  private readonly base: Parser;
  private readonly stops = new WeakMap<Tree, number>();

  constructor(base: Parser) {
    super();
    this.base = base;
  }

  createParse(
    input: Input,
    fragments: readonly TreeFragment[],
    ranges: readonly { from: number; to: number }[],
  ): PartialParse {
    const { stops } = this;
    const start = ranges[0]?.from ?? 0;
    // Lezer Markdown 1.7.2 leaves a zero-length placeholder when a reused
    // block crosses a single partial-parse end. Cap reuse before that end.
    const only = ranges.length === 1 ? ranges[0] : undefined;
    const end =
      only !== undefined && only.to < input.length ? only.to : Infinity;
    const parse = this.base.createParse(
      input,
      fragments.flatMap((fragment) => {
        const stop = stops.get(fragment.tree) ?? Infinity;
        return fragmentBefore(fragment, Math.min(end, stop - fragment.offset));
      }),
      ranges,
    );
    return {
      advance() {
        const tree = parse.advance();
        if (tree !== null && parse.stoppedAt !== null)
          stops.set(tree, parse.stoppedAt - start);
        return tree;
      },
      get parsedPos() {
        return parse.parsedPos;
      },
      get stoppedAt() {
        return parse.stoppedAt;
      },
      stopAt(position) {
        parse.stopAt(position);
      },
    };
  }
}

/** The part of a fragment before `end`, or nothing. */
function fragmentBefore(
  fragment: TreeFragment,
  end: number,
): readonly TreeFragment[] {
  if (fragment.from >= end) return [];
  if (fragment.to <= end) return [fragment];
  return [
    new TreeFragment(
      fragment.from,
      end,
      fragment.tree,
      fragment.offset,
      fragment.openStart,
      true,
    ),
  ];
}

/** The shared grammar for a complete outline and other structural reads. */
export function headlessNoteMarkdown(): LanguageSupport {
  return markdownWithFences(() => null);
}

export function markdownWithFences(
  codeLanguages: (info: string) => LanguageDescription | null,
): LanguageSupport {
  const content = markdown({
    extensions: [
      GFM,
      highlightMarkdownExtension,
      autolinkMarkdownExtension,
      mathMarkdownExtension,
      footnoteMarkdownExtension,
      wikiLinkMarkdownExtension,
    ],
    codeLanguages,
  });
  return yamlFrontmatter({
    content: new LanguageSupport(
      new Language(
        content.language.data,
        new PartialMarkdownParser(content.language.parser),
        [],
        content.language.name,
      ),
      content.support,
    ),
  });
}

/** How many pumps of the parser {@link parsedWhole} allows before it refuses. */
const wholeDocumentAttemptBound = 500;

/** How much parsing work one pump of {@link parsedWhole} buys, in milliseconds. */
const wholeDocumentSliceBudget = 5000;

/** Tuning knobs of {@link parsedWhole}, for a test that proves its refusal. */
export type ParsedWholeOptions = {
  /**
   * Overrides the attempt bound.
   *
   * A test sets this to 0 to force the refusal without waiting on a slow
   * machine: a fresh state only ever parses its initial viewport of about
   * 3000 characters, so a document past that length is provably partial
   * before the first pump.
   */
  readonly attempts?: number;
};

/** A complete parse whose tree has reached the state field. */
function wholeTreeReady(state: EditorState): boolean {
  return (
    syntaxTreeAvailable(state, state.doc.length) &&
    ensureSyntaxTree(state, state.doc.length, 0) === syntaxTree(state)
  );
}

/**
 * Pumps the parser of a state until its whole parse is complete.
 *
 * The outer tree of a mixed parse can cover the document while its nested
 * trees are still incomplete. CodeMirror's completion check, rather than
 * the outer length, states when the body and its fence languages are ready.
 *
 * A view parses at least its viewport before it renders, so the live
 * preview always reads a tree that is ready for what is on screen. A
 * headless state, the kind a test or an offline reader builds, parses in
 * slices instead and keeps the unfinished work in its parse context. This
 * helper drives that background work into the state field one slice at a
 * time, the same way `@codemirror/language` drives it during idle time in a
 * real view.
 *
 * The bound exists so a stuck parse fails loudly instead of spinning
 * forever. When the tree still does not cover the document after the bound
 * is spent, this throws instead of handing back a state whose tree is
 * partial: a caller that compares a partial tree against the whole document
 * would read the gap as a Markdown defect instead of a parser refusal.
 */
export function parsedWhole(
  state: EditorState,
  options: ParsedWholeOptions = {},
): EditorState {
  const attemptBound = options.attempts ?? wholeDocumentAttemptBound;
  let current = state;
  for (
    let attempt = 0;
    attempt < attemptBound && !wholeTreeReady(current);
    attempt += 1
  ) {
    ensureSyntaxTree(current, current.doc.length, wholeDocumentSliceBudget);
    current = current.update({}).state;
  }
  const reached = syntaxTree(current).length;
  if (!wholeTreeReady(current))
    throw new Error(
      `the parser stopped at ${String(reached)} of ${String(current.doc.length)} characters`,
    );
  return current;
}
