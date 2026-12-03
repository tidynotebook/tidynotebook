import type { Rule } from './check.ts';

export const faults: readonly {
  name: string;
  state: string;
  mode: 'desktop-light' | 'phone-light';
  css?: string;
  removeAttribute?: { selector: string; name: string };
  rule: Rule;
}[] = [
  {
    name: 'wide-markdown-bullet-gap',
    state: 'note-plan',
    mode: 'desktop-light',
    css: '.cm-editor .cm-np-bullet { text-align: start !important }',
    rule: 'C2 mark spacing',
  },
  {
    name: 'wide-toolbar-overruns-note-column',
    state: 'note-plan',
    mode: 'desktop-light',
    css: '[data-note-toolbar-column] { max-width: none }',
    rule: 'C8 column alignment',
  },
  {
    name: 'phone-editor-toolbar-wraps',
    state: 'note-plan',
    mode: 'phone-light',
    css: '[data-note-toolbar-column] [role=toolbar] { flex-wrap: wrap; overflow-x: visible }',
    rule: 'C1 editor toolbar row',
  },
  {
    name: 'scrolling-desktop-picker-footer',
    state: 'short-reminder-picker',
    mode: 'desktop-light',
    css: '[role=dialog][data-overlay-align] { overflow-y: auto }',
    rule: 'C3 picker footer',
  },
  {
    name: 'curved-row-divider',
    state: 'tasks-today',
    mode: 'desktop-light',
    css: '[data-task-row] { border-bottom: 1px solid currentColor; border-radius: 8px }',
    rule: 'C1 curved divider',
  },
  {
    name: 'unaligned-menu',
    state: 'tasks-composer-priority',
    mode: 'desktop-light',
    css: '[role=menu][data-overlay-align] { transform: translateX(12px) }',
    rule: 'C8 overlay edge',
  },
  {
    name: 'missing-overlay-recipe',
    state: 'tasks-composer-priority',
    mode: 'desktop-light',
    removeAttribute: { selector: '[role=menu]', name: 'data-overlay-align' },
    rule: 'C8 overlay edge',
  },
  {
    name: 'unaligned-menu-check',
    state: 'tasks-composer-priority',
    mode: 'desktop-light',
    css: '[data-menu-check] { transform: translateX(-16px) }',
    rule: 'C8 indicator edge',
  },
  {
    name: 'hidden-sheet-footer',
    state: 'tasks-composer-deadline',
    mode: 'phone-light',
    css: '[data-phone-sheet-footer] { transform: translateY(96px) }',
    rule: 'C3 sheet footer',
  },
  {
    name: 'missing-shared-footer',
    state: 'notes-new-folder',
    mode: 'desktop-light',
    removeAttribute: {
      selector: '[role=dialog] .ui-dialog-footer',
      name: 'data-dialog-footer',
    },
    rule: 'C3 shared footer',
  },
  {
    name: 'dialog-bottom-padding',
    state: 'notes-new-folder',
    mode: 'desktop-light',
    css: '[role=dialog] { padding-bottom: 44px }',
    rule: 'C3 dialog inset',
  },
  {
    name: 'centered-assignee-choices',
    state: 'tasks-composer-ambiguous',
    mode: 'desktop-light',
    css: '[data-assignee-choices] button { text-align: center }',
    rule: 'C8 assignee choices',
  },
  {
    name: 'missing-assignee-row-recipe',
    state: 'tasks-composer-ambiguous',
    mode: 'phone-light',
    removeAttribute: {
      selector: '[data-assignee-choices] button',
      name: 'data-menu-row',
    },
    rule: 'C8 assignee choices',
  },
  {
    name: 'loose-composer-title-spacing',
    state: 'tasks-composer-typing',
    mode: 'desktop-light',
    css: '#task-title, [data-task-title-mirror] { word-spacing: 4px }',
    rule: 'C9 task title spacing',
  },
  {
    name: 'loose-composer-placeholder-spacing',
    state: 'tasks-today-composer',
    mode: 'phone-light',
    css: '#task-title::placeholder { letter-spacing: 2px }',
    rule: 'C9 task title spacing',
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
