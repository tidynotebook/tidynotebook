/** React-free styles for server-rendered controls and public page frames. */
import {
  buttonClassName,
  fieldClassName,
  taskBoxClassName,
} from './control-classes.ts';
import { textAreaClassName } from './field-classes.ts';
import { transitionSurface } from './motion.ts';
export { publicLayout } from './public-layout.ts';
export { codeFigureClassName } from './code-figure.ts';
export const noteScrollClassName =
  'content-note-scroll:max-w-full content-note-scroll:overflow-x-auto content-note-scroll:focus-visible:focus-outline-inset content-math-inline:inline-block content-math-inline:align-middle content-interactive-math:overflow-visible content-math-display:block content-math-display-body:w-max content-math-display-body:min-w-full content-math-overhang:block';

export const noteProseClassName = `${noteScrollClassName} wrap-anywhere content-mark:rounded-sm content-mark:bg-mark-surface content-mark:px-0.5 content-mark:text-strong content-mark-link:text-strong content-note-indent:ps-note-indent content-note-quote:relative content-note-quote:border-edge-line content-note-quote:before:absolute content-note-quote:before:inset-y-0 content-note-quote:before:start-0 content-note-quote:before:border-s-2 content-note-quote:before:border-inherit content-table-scroll:w-fit content-table-cell:wrap-break-word`;

const withoutMotion = (classes: string, motion: string) =>
  classes
    .split(' ')
    .filter((name) => !motion.split(' ').includes(name))
    .join(' ');
export const staticButtonClasses = withoutMotion(
  buttonClassName(),
  transitionSurface,
);
export const staticFieldClasses = fieldClassName();
export const staticTaskBoxClasses = taskBoxClassName()
  .split(' ')
  .map((name) => `content-task-list-item-input:${name}`)
  .join(' ');

export const staticTextAreaClasses = textAreaClassName({ size: 'short' });
