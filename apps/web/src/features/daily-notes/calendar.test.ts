import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { formatCalendarDate, type CalendarDate } from '@tidynotebook/core';
import { SidebarCalendar } from './calendar.tsx';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

await test('the month title can do more than the day of today', async (t) => {
  const done: string[] = [];
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  t.after(() => act(async () => root.unmount()));
  const draw = (onToday?: (date: CalendarDate) => void) =>
    act(async () =>
      root.render(
        createElement(SidebarCalendar, {
          today: { year: 2027, month: 1, day: 13 },
          openNoteDate: null,
          daysWithNotes: () => new Set<number>(),
          onOpen: (date) => done.push(`open ${formatCalendarDate(date)}`),
          ...(onToday && { onToday }),
        }),
      ),
    );
  const press = (selector: string) =>
    act(async () => {
      const button = box.querySelector<HTMLButtonElement>(selector);
      assert.ok(button, selector);
      button.click();
    });
  const title = '[aria-label="Open today\'s note"]';
  await draw((date) => done.push(`write ${formatCalendarDate(date)}`));
  await press(title);
  await press('[aria-current="date"]');
  assert.deepEqual(done.splice(0), ['write 2027-01-13', 'open 2027-01-13']);
  await draw();
  await press(title);
  assert.deepEqual(done, ['open 2027-01-13']);
});
