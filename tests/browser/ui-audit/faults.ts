import type { Rule } from './check.ts';

export const faults: readonly {
  name: string;
  state: string;
  mode: 'desktop-light' | 'phone-light';
  css: string;
  rule: Rule;
}[] = [
  {
    name: 'dialog-bottom-padding',
    state: 'notes-new-folder',
    mode: 'desktop-light',
    css: '[role=dialog] { padding-bottom: 44px }',
    rule: 'C3 dialog inset',
  },
  {
    name: 'dialog-title-line-height',
    state: 'notes-new-folder',
    mode: 'desktop-light',
    css: '[role=dialog] h2 { line-height: 19px }',
    rule: 'C9 type role',
  },
  {
    name: 'overlapping-dialog-actions',
    state: 'notes-new-folder',
    mode: 'desktop-light',
    css: '[role=dialog] .ui-dialog-footer button + button { margin-left: -24px }',
    rule: 'C1 overlap',
  },
  {
    name: 'short-phone-actions',
    state: 'notes-new-folder',
    mode: 'phone-light',
    css: '[role=dialog] button { height: 30px }',
    rule: 'C10 touch target',
  },
  {
    name: 'shifted-task-column',
    state: 'tasks-today',
    mode: 'desktop-light',
    css: 'main section { padding-left: 10px } main li { padding-left: 10px }',
    rule: 'C8 column alignment',
  },
  {
    name: 'extra-field-gap',
    state: 'notes-new-folder',
    mode: 'desktop-light',
    css: '[role=dialog] label:first-of-type { margin-top: 30px }',
    rule: 'C2 group spacing',
  },
  {
    name: 'rule-under-title',
    state: 'notes-new-folder',
    mode: 'desktop-light',
    css: '[role=dialog] h2 { padding-bottom: 0; margin-bottom: 0; border-bottom: 1px solid currentColor }',
    rule: 'C1 rule clearance',
  },
  {
    name: 'unequal-ghost-and-primary',
    state: 'notes-new-folder',
    mode: 'desktop-light',
    css: '[role=dialog] button:last-of-type { height: 36px }',
    rule: 'C4 control height',
  },
];
