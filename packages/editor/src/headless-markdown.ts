/**
 * The shared Markdown parser without the optional fence languages.
 * A structural read can load this module without bringing in their bundles.
 */
import { markdown } from '@codemirror/lang-markdown';
import { yamlFrontmatter, yamlLanguage } from '@codemirror/lang-yaml';
import {
  ensureSyntaxTree,
  Language,
  type LanguageDescription,
  LRLanguage,
  LanguageSupport,
  syntaxTree,
  syntaxTreeAvailable,
} from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import { GFM } from '@lezer/markdown';
import {
  NodeType,
  Parser,
  parseMixed,
  Tree,
  TreeFragment,
  type Input,
  type ParseWrapper,
  type PartialParse,
} from '@lezer/common';
import { frontMatterLines } from '@tidynotebook/markdown';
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

/**
 * The front matter at the start of a note, with the start of the line after it.
 * A long note is read in parts, because each key press asks for this.
 */
function frontMatterOf(input: Input) {
  for (let size = 4096; ; size *= 8) {
    const text = input.read(0, Math.min(size, input.length));
    const front = frontMatterLines(text);
    const lineEnd = front === null ? -1 : text.indexOf('\n', front.close);
    if (front !== null && lineEnd >= 0) return { ...front, end: lineEnd + 1 };
    if (size >= input.length) return front && { ...front, end: input.length };
    if (!/^\uFEFF?---[ \t]*(?:\n|$)/.test(text)) return null;
  }
}

/**
 * Divides a note into its front matter and its Markdown body.
 *
 * The grammar of `@codemirror/lang-yaml` reads each note that starts with
 * `---` as front matter, also when no line closes it, and then the note has no
 * Markdown. This parser makes the same nodes, but it asks the rule that the
 * published page and the lists of tags use.
 */
class NoteParser extends Parser {
  private readonly types: readonly NodeType[];
  private readonly nested: ParseWrapper;

  constructor(types: readonly NodeType[], body: Parser) {
    super();
    this.types = types;
    this.nested = parseMixed((node) => {
      if (node.name === 'FrontmatterContent')
        return { parser: yamlLanguage.parser };
      return node.name === 'Body' ? { parser: body } : null;
    });
  }

  private node(
    name: string,
    length: number,
    children: readonly (readonly [Tree, number])[] = [],
  ): Tree {
    return new Tree(
      this.types.find((type) => type.name === name) ?? NodeType.none,
      children.map(([tree]) => tree),
      children.map(([, at]) => at),
      length,
    );
  }

  /** The body ends at `stop`, so the tree states how far the parse came. */
  private divided(input: Input, stop: number): Tree {
    const front = frontMatterOf(input);
    if (front === null) {
      const length = Math.min(stop, input.length);
      return this.node('Document', length, [[this.node('Body', length), 0]]);
    }
    const { from, inside, close, end } = front;
    const length = Math.max(end, Math.min(stop, input.length));
    const properties = this.node('Frontmatter', end - from, [
      [this.node('DashLine', inside - from), 0],
      [this.node('FrontmatterContent', close - inside), inside - from],
      [this.node('DashLine', end - close), close - from],
    ]);
    return this.node('Document', length, [
      [properties, from],
      [this.node('Body', length - end), end],
    ]);
  }

  createParse(
    input: Input,
    fragments: readonly TreeFragment[],
    ranges: readonly { from: number; to: number }[],
  ): PartialParse {
    let stoppedAt: number | null = null;
    const outer: PartialParse = {
      advance: () => this.divided(input, stoppedAt ?? input.length),
      parsedPos: 0,
      get stoppedAt() {
        return stoppedAt;
      },
      stopAt(position) {
        stoppedAt = position;
      },
    };
    return this.nested(outer, input, fragments, ranges);
  }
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
  const front = yamlFrontmatter({ content });
  const { language } = front;
  const types =
    language instanceof LRLanguage ? language.parser.nodeSet.types : [];
  return new LanguageSupport(
    new Language(
      language.data,
      new NoteParser(types, new PartialMarkdownParser(content.language.parser)),
      [],
      language.name,
    ),
    content.support,
  );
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
