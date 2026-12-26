import { fieldClassName, fieldEdge, fieldSurface } from './control-classes.ts';

/**
 * The appearance of a field of several lines, as classes.
 *
 * It is a field in every part but its size: it holds a document in Markdown,
 * so it is tall, a person can make it taller, and it sets its text in the
 * code face at the control step, as a source text is.
 */
export function textAreaClassName(
  options: {
    readonly invalid?: boolean | undefined;
    readonly size?: 'document' | 'short' | 'growing';
  } = {},
): string {
  return [
    `block w-full ${options.size === 'growing' ? 'max-h-48' : options.size === 'short' ? '' : 'min-h-64 font-mono'} resize-y py-2 text-body placeholder:text-body ${fieldSurface}`,
    fieldEdge(options.invalid === true),
  ].join(' ');
}

/**
 * The appearance of a select, as classes: a field with its own chevron.
 *
 * Safari on iOS and on macOS draws a native select in its own shape and
 * height and ignores the height of a field, so the select stood apart from
 * the fields beside it. The native appearance is removed, the field recipe
 * draws the box, and `SelectField` draws the chevron in the space at the end.
 */
export function selectClassName(): string {
  return fieldClassName({
    className:
      'ui-select cursor-pointer appearance-none pe-select-edge aria-disabled:cursor-not-allowed aria-disabled:text-muted',
  });
}
