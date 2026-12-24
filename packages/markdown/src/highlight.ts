/**
 * The highlight of `highlight-syntax.ts`, as a micromark construct and the node
 * that it makes.
 *
 * The construct pairs its marks as the strikethrough of GFM does. It builds the
 * events of a text in one new list, so a long paragraph costs its size.
 */
import type { Parent, PhrasingContent } from 'mdast';
import type {
  Code,
  Construct,
  Effects,
  Event,
  Extension,
  State,
  Token,
  TokenizeContext,
} from 'micromark-util-types';
import type { Processor } from 'unified';
import { highlightRun } from './highlight-syntax.ts';

/** A highlighted text of a note. */
export interface Highlight extends Parent {
  type: 'highlight';
  children: PhrasingContent[];
}

declare module 'mdast' {
  interface PhrasingContentMap {
    highlight: Highlight;
  }
  interface RootContentMap {
    highlight: Highlight;
  }
}

declare module 'micromark-util-types' {
  interface TokenTypeMap {
    highlight: 'highlight';
    highlightSequence: 'highlightSequence';
    highlightSequenceTemporary: 'highlightSequenceTemporary';
    highlightText: 'highlightText';
  }
}

const equals = 61;

/** The character of one code. A line ending and a tab read as a space. */
function characterOf(code: Code): string {
  if (code === null) return '';
  return code < 0 ? ' ' : String.fromCharCode(code);
}

function tokenizeHighlight(
  this: TokenizeContext,
  effects: Effects,
  ok: State,
  nok: State,
): State {
  const { previous, events } = this;
  let size = 0;
  return start;

  function start(code: Code): State | undefined {
    if (previous === equals && events.at(-1)?.[1].type !== 'characterEscape')
      return nok(code);
    effects.enter('highlightSequenceTemporary');
    return more(code);
  }

  function more(code: Code): State | undefined {
    if (code === equals) {
      if (size === 2) return nok(code);
      effects.consume(code);
      size += 1;
      return more;
    }
    if (size < 2) return nok(code);
    const token = effects.exit('highlightSequenceTemporary');
    const run = highlightRun(characterOf(previous), characterOf(code));
    token._open = run.open;
    token._close = run.close;
    return ok(code);
  }
}

/** Resolves the constructs that a highlight can hold, such as emphasis. */
function resolveInside(events: Event[], context: TokenizeContext): Event[] {
  let resolved = events;
  const { null: constructs = [] } = context.parser.constructs.insideSpan;
  for (const { resolveAll } of constructs)
    if (resolveAll) resolved = resolveAll(resolved, context);
  return resolved;
}

/** Joins each closing mark to the nearest mark that can open before it. */
function resolveHighlights(events: Event[], context: TokenizeContext): Event[] {
  const result: Event[] = [];
  const openers: number[] = [];
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (event === undefined) continue;
    const [kind, token] = event;
    if (kind !== 'enter' || token.type !== 'highlightSequenceTemporary') {
      result.push(event);
      continue;
    }
    // The exit of the mark follows its entry, so both go together.
    index += 1;
    const at = token._close === true ? openers.pop() : undefined;
    const opening = at === undefined ? undefined : result[at]?.[1];
    if (at === undefined || opening === undefined) {
      if (token._open === true) openers.push(result.length);
      token.type = 'data';
      result.push(['enter', token, context], ['exit', token, context]);
      continue;
    }
    const inside = resolveInside(result.slice(at + 2), context);
    result.length = at;
    opening.type = 'highlightSequence';
    token.type = 'highlightSequence';
    const highlight: Token = {
      type: 'highlight',
      start: { ...opening.start },
      end: { ...token.end },
    };
    const text: Token = {
      type: 'highlightText',
      start: { ...opening.end },
      end: { ...token.start },
    };
    result.push(
      ['enter', highlight, context],
      ['enter', opening, context],
      ['exit', opening, context],
      ['enter', text, context],
    );
    for (const inner of inside) result.push(inner);
    result.push(
      ['exit', text, context],
      ['enter', token, context],
      ['exit', token, context],
      ['exit', highlight, context],
    );
  }
  // micromark keeps its reference to the list, so the list takes the result.
  events.length = 0;
  for (const event of result) events.push(event);
  return events;
}

const highlightConstruct: Construct = {
  name: 'highlight',
  tokenize: tokenizeHighlight,
  resolveAll: resolveHighlights,
};

const highlightExtension: Extension = {
  text: { [equals]: highlightConstruct },
  insideSpan: { null: [highlightConstruct] },
};

/** Adds the highlight to a processor. */
export function remarkHighlight(this: Processor): undefined {
  const data = this.data();
  (data.micromarkExtensions ??= []).push(highlightExtension);
  (data.fromMarkdownExtensions ??= []).push({
    enter: {
      highlight(token) {
        this.enter({ type: 'highlight', children: [] }, token);
      },
    },
    exit: {
      highlight(token) {
        this.exit(token);
      },
    },
  });
}
