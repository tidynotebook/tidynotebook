/**
 * The bare web addresses of GFM for the Lezer parser, with work that grows
 * with the paragraph (record 0185).
 *
 * For each address, the parser of the library asks whether a link is open,
 * and each answer reads every part of the paragraph before it. Only a square
 * bracket opens or closes a link, so one answer holds until the next one.
 */
import {
  Autolink,
  type InlineContext,
  type MarkdownConfig,
} from '@lezer/markdown';

/** The first letters of `www.` and `http`, the only addresses that ask. */
const letterW = 119;
const letterH = 104;

type Answer = { readonly open: boolean; readonly until: number };
const answers = new WeakMap<InlineContext, Answer>();

function hasOpenLink(context: InlineContext, at: number): boolean {
  let answer = answers.get(context);
  if (answer === undefined || at > answer.until) {
    const next = context.text.slice(at - context.offset).search(/[[\]]/);
    answer = {
      open: context.hasOpenLink,
      until: next === -1 ? Infinity : at + next,
    };
    answers.set(context, answer);
  }
  return answer.open;
}

export const autolinkMarkdownExtension: MarkdownConfig = {
  parseInline: (Autolink.parseInline ?? []).map((library) => ({
    ...library,
    parse: (context, next, at) =>
      library.parse(
        next === letterW || next === letterH
          ? new Proxy(context, {
              get: (target, key): unknown =>
                key === 'hasOpenLink'
                  ? hasOpenLink(target, at)
                  : Reflect.get(target, key, target),
            })
          : context,
        next,
        at,
      ),
  })),
};
