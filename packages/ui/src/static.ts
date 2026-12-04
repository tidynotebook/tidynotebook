/** React-free styles for server-rendered controls and public page frames. */
import {
  buttonClassName,
  fieldClassName,
  taskBoxClassName,
  textAreaClassName,
} from './control-classes.ts';
import { transitionSurface } from './motion.ts';
export { publicLayout } from './public-layout.ts';
export { codeFigureClassName } from './code-figure.ts';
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
