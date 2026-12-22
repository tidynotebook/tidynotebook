/** The view of the sidebar (record 0105). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultSidebarView,
  parseSidebarView,
  shownSidebarView,
  sidebarViewLabels,
  sidebarViews,
} from './sidebar-view.ts';

await test('Tasks is the view of a new installation', () => {
  assert.equal(defaultSidebarView, 'tasks');
  assert.equal(sidebarViews[0], 'tasks');
});

await test('a stored view comes back, and anything else falls back', () => {
  for (const view of sidebarViews) assert.equal(parseSidebarView(view), view);
  for (const broken of [null, '', 'daily', 'Calendar'])
    assert.equal(parseSidebarView(broken), defaultSidebarView);
});

await test('every view has its own name in sentence case', () => {
  const names = sidebarViews.map((view) => sidebarViewLabels[view]);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(name, /^[A-Z][a-z ]+$/);
});

await test('the page chooses the view, unless the person chose the calendar', () => {
  assert.equal(shownSidebarView('notes', true), 'tasks');
  assert.equal(shownSidebarView('tasks', false), 'notes');
  assert.equal(shownSidebarView('calendar', true), 'calendar');
});
