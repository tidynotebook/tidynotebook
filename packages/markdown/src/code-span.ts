/**
 * The code span of CommonMark, with a resolver whose work grows with the span.
 *
 * The resolver of micromark removes the extra events of each line from one
 * list, which costs the square of a span of many lines. This construct joins
 * the events of each line first, so that resolver finds nothing to remove.
 */
import { codeText } from 'micromark-core-commonmark';
import type { Event, Extension } from 'micromark-util-types';

/** The events before and after the text of a span: its two backtick runs. */
const edge = 3;

function joinLines(events: Event[]): Event[] {
  // The resolver reads the first and the last token to find the padding.
  const from = edge + 2;
  const to = events.length - from;
  if (to <= from) return events;
  const joined = events.slice(0, from);
  let open: Event | undefined;
  for (let index = from; index < to; index += 2) {
    const enter = events[index];
    const exit = events[index + 1];
    if (enter === undefined || exit === undefined) break;
    const token = enter[1];
    if (open !== undefined && token.type !== 'lineEnding') {
      open[1].end = token.end;
      if (token.type === 'codeTextData') open[1].type = token.type;
      continue;
    }
    joined.push(enter, exit);
    open = token.type === 'lineEnding' ? undefined : enter;
  }
  for (const event of events.slice(to)) joined.push(event);
  return joined;
}

export const codeSpanExtension: Extension = {
  disable: { null: ['codeText'] },
  text: {
    96: {
      ...codeText,
      name: 'codeSpan',
      resolve: (events, context) =>
        codeText.resolve?.(joinLines(events), context) ?? events,
    },
  },
};
