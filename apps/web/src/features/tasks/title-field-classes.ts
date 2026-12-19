import { transitionFieldLine } from '@tidynotebook/ui';

/**
 * The wrapper of the name or the description field, as classes. A neutral
 * line marks the field that has the caret. It is in the middle of the 12 px
 * between the two texts.
 */
export const taskTextFieldClassName = `relative before:pointer-events-none before:absolute before:inset-x-1/2 before:-bottom-1.5 coarse:before:bottom-1 before:border-b before:border-muted focus-within:before:inset-x-0 focus-within:starting:before:inset-x-1/2 ${transitionFieldLine}`;
