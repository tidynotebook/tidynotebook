import { focusOutlineInset } from './control-classes.ts';

/**
 * The title uses a separate text layer for highlights, so its native text
 * stays transparent.
 *
 * The description takes the smaller muted text of the description in a task
 * row, so the editor keeps the two levels of the row it replaces. Under touch
 * the two fields share the padding and the distance of that row.
 *
 * On a phone the actions of the editor stick to the foot of the screen, so the
 * title and the description keep the height of that bar free below them.
 */
export function inlineTextAreaClassName(
  part: 'title' | 'description' | 'detail-title' | 'step',
): string {
  const text =
    part === 'title'
      ? 'relative wrap-anywhere text-body placeholder:text-body text-transparent'
      : part === 'detail-title'
        ? 'text-title-header text-strong'
        : part === 'step'
          ? 'wrap-anywhere text-secondary placeholder:text-secondary text-strong'
          : 'text-secondary placeholder:text-secondary text-muted';
  const target =
    part === 'title'
      ? 'coarse:pt-touch-row coarse:pb-0.5 max-md:scroll-mb-16'
      : part === 'description'
        ? 'coarse:pb-touch-row max-md:scroll-mb-16'
        : 'coarse:min-h-touch-target coarse:py-touch-row';
  return `block w-full resize-none field-sizing-content border-0 bg-transparent caret-strong ${focusOutlineInset} ${target} placeholder:text-muted ${text}`;
}

/**
 * The appearance of a field with no box of its own, as classes.
 *
 * The query of the command palette is a field inside a surface that already
 * frames it, so it takes no edge, no fill and no radius, and it takes the
 * body step of the chrome and the target height of every field. It owns
 * equal inner block padding, including the space above a containing row edge.
 */
export function bareFieldClassName(): string {
  return `ui-field ui-bare-field h-control coarse:h-touch-target py-field-block coarse:py-touch-row min-w-0 flex-1 border-0 bg-transparent text-body placeholder:text-body text-strong placeholder:text-muted`;
}
